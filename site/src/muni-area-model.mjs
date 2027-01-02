// The Muni planner's arithmetic, shared by the page (src/pages/transportation-muni-area-planner.mjs, which sends the
// browser functions by their source), the budget build (scripts/muni-budget-build.mjs) and the tests.
//
// A trip's Muni minutes under a set of line changes are scenario()'s: today's map minutes plus each lever's change as
// R5 routed it (tools/muni/area-scenarios/area-scenario-build.py's docstring). A trip counts by the convenience map's
// own rule (tools/travel/convenience-map.py mix_share(), freeShare() here): each person's chance of being free to leave
// the car home falls smoothly with the quickest Muni, walk or bike ride they're comfortable on over the drive. The
// walks and rides are the build's "alt" column, fixed, since a Muni change doesn't move them.

/** Each lever's moved pairs as a Map pair -> minutes, built once per area. The file lists them flat, each pair as
 * its distance past the one before: 4, 26, 3, 19 is pair 4 at 26 minutes and pair 7 at 19. */
export function leverMaps(D) {
  const M = {};
  for (const [id, L] of Object.entries(D.levers)) { M[id] = new Map(); for (let i = 0, k = 0; i < L.length; i += 2) M[id].set((k += L[i]), L[i + 1]); }
  return M;
}

const ROUTED_MIN = 90;   // the longest trip R5 was asked for (area-scenario-build.py ROUTED_MIN)

/** One lever's change in a pair's minutes from the base R5 run, r0 (0 when it doesn't move it). A trip a lever takes past
 * the 90 minutes R5 routes to (null) counts as one of 90, as today's does in r0. */
export function delta(M, id, k, r0) {
  const m = M[id] ? M[id].get(k) : undefined;
  if (m === undefined) return 0;
  return (m == null ? ROUTED_MIN : m) - r0;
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
 * of headway removed (1 - 1/k), speed in percent. levels.own: a line with frequency levels of its own (rail and the cable cars). */
export function lineParts(line, s, levels) {
  const parts = [];
  if (s.k > 1) {
    const F = levels.own?.[line] || levels.freq, i = Math.min(F.length - 1, F.findIndex((z) => s.k <= z) >>> 0), x = 1 - 1 / s.k, xb = 1 - 1 / F[i];   // the level at or above k, or the top one
    if (i === 0) parts.push([[`${line}:f${F[0]}`, Math.min(1, x / xb)]]);
    else { const xa = 1 - 1 / F[i - 1], t = Math.min(1, (x - xa) / (xb - xa)); parts.push([[`${line}:f${F[i - 1]}`, 1 - t], [`${line}:f${F[i]}`, t]]); }
  }
  if (s.p > 0) {
    const [a, b] = levels.speed, sc = s.scope === "line" ? "sl" : "sa";
    if (s.p <= a) parts.push([[`${line}:${sc}${a}`, s.p / a]]);
    else parts.push([[`${line}:${sc}${a}`, 1 - (s.p - a) / (b - a)], [`${line}:${sc}${b}`, (s.p - a) / (b - a)]]);
  }
  if (s.stops) parts.push([[`${line}:st`, 1]]);
  return parts;
}

/** A pair's Muni minutes today: the map's, or for a trip the map has none for within the hour, R5's own, 90
 * minutes at most, plus the area's gap (area-scenario-build.py's docstring, OVER AN HOUR), never under 60. */
export function anchor(D, p) {
  return p[3] == null ? Math.max(60, p[4] + D.adj) : p[3];
}

/** Minutes a trip saves when several lines change, from each line's change on its own: the biggest in full and half of
 * the rest. Lines that run side by side stand in for each other, so their savings don't add up. The half came from an
 * earlier round of plans routed whole, and stayed as it was through the check in routed-plans.json. Those plans only add
 * buses; speed and stop changes use the half unchecked. */
export function together(ds) {
  let top = null, sum = 0;
  for (const d of ds) if (d) { sum += d; if (top == null || d < top) top = d; }
  return top == null ? 0 : top + 0.5 * (sum - top);
}

/** One pair's Muni minutes under lever groups (each a list of [lever id, weight]): today's plus each line's changes,
 * put together by together(). More buses can save a trip no more than the wait in it today (its "wait" column), so the
 * wait left never goes under zero; faster riding, fewer stops and a new route save on top of that. The rule scenario()
 * applies to every pair. */
export function pairMinutes(D, M, groups, k) {
  const p = D.pairs[k], by = {};
  let ride = 0;
  for (const g of groups) for (const [id, w] of g) {
    const [l, lever] = id.split(":"), d = w * delta(M, id, k, p[4]);
    by[l] = (by[l] || 0) + d;
    if (lever[0] !== "f") ride += Math.min(0, d);
  }
  return Math.max(0, anchor(D, p) + Math.max(together(Object.values(by)), ride - p[8]));
}

/** Whether a trip that saves this many minutes, averaged over when people set out, counts its people among those with a faster Muni trip: 1 from one
 * minute up, else 0. Where a few seconds' luck in when buses start moves many people over that line, countKind() says so. */
export function faster(saved) { return saved >= 1 - 1e-6 ? 1 : 0; }

/** The share of pair p's people free to choose at m Muni minutes. The map counts no Muni trip over 60 minutes, so
 * today such a trip has its walks and rides alone; a change adds what it's worth over the trip's real time today. */
export function pairShare(D, p, m, alt = p[7]) {
  const c = D.rule.centres[p[0]], f = (x) => freeShare(x, alt, p[2], c, D.rule.slope);
  return p[3] == null ? f(null) + Math.max(0, f(m) - f(anchor(D, p))) : f(m);
}

/** Each pair's Muni minutes with the scenario's levers , today's plus the changes. S: {lines: {id: {k, p,
 * scope, stops}}, newRoute: bool}. */
export function scenario(D, M, S) {
  const groups = [];
  for (const [line, s] of Object.entries(S.lines || {})) for (const g of lineParts(line, s, D.levels)) groups.push(g);
  if (S.newRoute && M["NEW:new"]) groups.push([["NEW:new", 1]]);
  const out = new Array(D.pairs.length);
  for (let k = 0; k < D.pairs.length; k++) out[k] = pairMinutes(D, M, groups, k);
  return out;
}

/** People a budget's buses newly free to choose, and how many of them are on a trip that takes Muni over an hour both
 * today and after, which the map shows as no trip: [over the hour, all]. areas: [{D, M}]; buses: {line name: buses}. */
export function overHourGain(areas, buses, price, trip = "w") {
  let over = 0, all = 0;
  for (const { D, M } of areas) {
    const lines = {};
    for (const l of D.lines) if (buses[l.name]) lines[l.id] = { k: busK(buses[l.name], price[l.name].peak), p: 0 };
    const now = scenario(D, M, { lines: {} }), then = scenario(D, M, { lines });
    D.pairs.forEach((p, k) => {
      if (p[0] !== trip || then[k] === now[k]) return;
      const g = p[1] * (pairShare(D, p, then[k]) - pairShare(D, p, now[k]));
      all += g;
      if (p[3] == null && then[k] >= 60) over += g;
    });
  }
  return [over, all];
}

/** Commuters whose trip a budget's buses speed up at all, the minutes they save on average, and how many of them it newly
 * frees to choose. */
export function spedUp(areas, buses, price) {
  let people = 0, minutes = 0, gain = 0;
  for (const { D, M } of areas) {
    const now = scenario(D, M, { lines: {} }), then = scenario(D, M, editScenario(D, null, buses, price, ""));
    D.pairs.forEach((p, k) => {
      if (p[0] !== "w" || !(then[k] < now[k])) return;
      people += p[1]; minutes += p[1] * (now[k] - then[k]); gain += p[1] * (pairShare(D, p, then[k]) - pairShare(D, p, now[k]));
    });
  }
  return [Math.round(people), +(minutes / people).toFixed(2), Math.round(gain)];
}

/** What the count of faster trips is made of under a budget's buses, commuters only: how many save at least half a minute,
 * one and two, and how much of the count gets its biggest saving from each line, most first: {cut: [[minutes,
 * people], ...], top: [[line, people], ...]}. */
export function fasterMakeup(areas, buses, price, cuts = [0.5, 1, 2]) {
  const cut = cuts.map((m) => [m, 0]), top = {};
  for (const { D, M } of areas) {
    const name = Object.fromEntries(D.lines.map((l) => [l.id, l.name])), S = editScenario(D, null, buses, price, "");
    const now = scenario(D, M, { lines: {} }), then = scenario(D, M, S);
    const parts = Object.entries(S.lines).flatMap(([id, s]) => lineParts(id, s, D.levels).map((g) => [name[id], g]));
    D.pairs.forEach((p, k) => {
      if (p[0] !== "w") return;
      const s = now[k] - then[k];
      for (const c of cut) if (s >= c[0] - 1e-6) c[1] += p[1];
      const part = p[1] * faster(s);
      if (!part) return;
      const by = {};
      for (const [l, g] of parts) for (const [lever, w] of g) by[l] = (by[l] || 0) + w * delta(M, lever, k, p[4]);
      const best = Object.keys(by).sort().reduce((a, l) => (a == null || by[l] < by[a] ? l : a), null);
      top[best] = (top[best] || 0) + part;
    });
  }
  return { cut: cut.map(([m, x]) => [m, Math.round(x)]), top: Object.entries(top).map(([l, x]) => [l, Math.round(x)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)) };
}

/** How far the page's gains sit from the same plans routed whole, in percent of the routed gain, [least, most]. R:
 * routed-plans.json; trip "w" or "h". Above 0 the page reads high. */
export function routedGap(R, trip) {
  const x = R[trip].map((r) => Math.round(100 * (r.page / mean(r.routed) - 1)));
  return [Math.min(...x), Math.max(...x)];
}
/** The plans made for one neighborhood against the same plans routed whole, a row a budget: the gains added up, the middle
 * size of gap in percent, and how many are off by half or more of those where either gain is at least 5 people. R.own's
 * areas are [the page's gain, the full check's average, its lowest run, its highest]. */
export function ownCheck(R) {
  return R.own.map((r) => {
    const gaps = Object.values(r.areas).filter((v) => Math.max(v[0], v[1]) >= 5).map((v) => (v[1] > 0 ? 100 * Math.abs(v[0] / v[1] - 1) : 999)).sort((a, b) => a - b), k = gaps.length >> 1;
    return { budget: r.budget, page: r.page, routed: mean(r.routed), areas: Object.keys(r.areas).length, of: gaps.length, middle: Math.round(gaps.length % 2 ? gaps[k] : (gaps[k - 1] + gaps[k]) / 2),
      half: gaps.filter((g) => g >= 50).length, quarter: gaps.filter((g) => g <= 25).length };
  });
}
/** The full checks the page can use, {city: {w, h}, area: {w: {hood: {slug: the city plan's, for that neighborhood}, district: {...}}, h}, hood: {slug:
 * its own plan's}, district: {w: {district: its own plan's}, h}}, each a list of {budget, v: [the page's gain, the check's average, its lowest run, its
 * highest], fast: people with a faster trip [on the page, in the check over all its starts], sets: [the check's on its first four starts, its last
 * four], many: the count over many more starts, where that plan has one}, or null for none. R: routed-plans.json; B: budget.json. A check counts only where the plan still buys what the checked one did and the
 * first wait counts the same way. */
export function checksOf(R, B) {
  const same = (x, plan, d) => JSON.stringify(Object.entries(x || {}).sort()) === JSON.stringify(Object.entries(allocate(plan || [], d).buses).sort());
  const on = R.wait === B.wait && R.run === B.run, some = (L) => (L.length ? L : null), good = (t) => on && (t === "w" || studentsChecked(R));
  // many: the count over many starts, where this very plan was routed at them. lean: for the city's plan, the whole city's count over many starts per
  // person we count on ours, for an area with too few people for a ratio of its own
  const many = (x, name) => (x && x[name] ? { many: x[name][1] } : {}), W = R.manyWhole || { city: {}, district: {} }, mil = (r) => r.budget / 1e6,
    lean = (x, name) => (x && x[name] ? { ...many(x, name), lean: W.city[name][1] / W.city[name][0] } : {});
  const whole = (r, x) => ({ budget: r.budget, ...(r.more && { more: true }), v: [r.page, mean(r.routed), Math.min(...r.routed), Math.max(...r.routed)], fast: r.faster, sets: r.sets, ...x });
  const part = (r, y, x = [0, 0, 0, 0], v = [0, 0, 0, 0]) => ({ budget: r.budget, ...(r.more && { more: true }), v, fast: x.slice(0, 2), sets: x.slice(2), ...y });
  const city = (t) => some((good(t) ? R[t] : []).filter((r) => same(r.buses, B.trips[t].plans.city, r.budget)).map((r) => whole(r, lean(W.city, t + mil(r)))));
  const dist = (t) => Object.fromEntries(B.districts.map(({ id }) => [id, some((good(t) && R.district ? R.district[t][id] || [] : []).filter((r) => same(r.buses, B.trips[t].plans.district[id], r.budget)).map((r) => whole(r)))]));
  // what the city's checked plans do for each area's own people
  const area = (t) => Object.fromEntries([["hood", B.hoods.map((h) => h.slug)], ["district", B.districts.map((d) => d.id)]].map(([by, ids]) => [by, Object.fromEntries(ids.map((id) => [id,
    some((good(t) ? R[t] : []).filter((r) => r.parts && same(r.buses, B.trips[t].plans.city, r.budget)).map((r) => part(r, lean(by === "hood" ? (W.city[t + mil(r)] && { [t + mil(r)]: [0, 0], ...(R.many || {})[id] }) : W.district[id], t + mil(r)), r.parts[by][id], (by === "hood" ? r.areas : r.districts)[id])))]))]));
  return { city: { w: city("w"), h: city("h") }, area: { w: area("w"), h: area("h") }, district: { w: dist("w"), h: dist("h") },
    hood: Object.fromEntries(B.hoods.map((h) => [h.slug, some((on ? [...R.own, ...(R.ownMore || [])] : []).filter((r) => same(r.buses[h.slug], B.trips.w.plans.hood[h.slug], r.budget)).map((r) => part(r, many((R.many || {})[h.slug], "own" + mil(r)), r.parts.hood[h.slug], r.areas[h.slug])))])) };
}
/** The checks that are of a plan that buys something, in millions a year: the budgets the slider marks for a view. A
 * neighborhood whose plan buys nothing at $5 million has no check there. checks: as checkRange()'s. */
export function checkedAt(checks, plan) {
  return (checks || []).filter((c) => allocate(plan, c.budget).n > 0).map((c) => c.budget / 1e6);
}
/** The marks under the slider for those budgets: [[millions, whether its number shows]]. One of the budgets we added later (more) gets its number where
 * that has room beside the others, a tenth of the track away, the largest first, so the slider's end has its own, and otherwise a tick alone. The slider still settles on it. */
export function markRow(checks, plan, stops) {
  const at = (m) => stopOf(stops, m) / (stops.length - 1), late = new Set((checks || []).filter((c) => c.more).map((c) => c.budget / 1e6)), all = checkedAt(checks, plan), on = all.filter((m) => !late.has(m));
  for (const m of all.slice().reverse()) if (late.has(m) && on.every((x) => Math.abs(at(x) - at(m)) >= 0.105)) on.push(m);
  return all.map((m) => [m, on.includes(m)]);
}
/** The counts of faster trips to show for a view, one for each purchase of its plan: {at: [{people, minutes, lo, hi, own}]}. people is our count,
 * on the starting minutes that didn't choose the plan, the one figure shown on every screen. lo and hi are the lowest and highest of every count we
 * have of the same plan: ours on each of its two sets of starting minutes, and where a full check of it covers the view, the check's on its first
 * four starts, its last four and all eight. Between two checked budgets a check's distance from our count moves in proportion to the money spent,
 * below the smallest it shrinks with it, and above the largest it holds. One more bus can't slow anyone down, so where a start time's luck would
 * take a figure down, it holds level.
 * Counts from few starts lean high, so where a check has one over many starts (many), that's the figure for its very plan, alone,
 * and under the city's plan the city's count and each area's are scaled to them at every other budget.
 * An area's own plan that ends with the same service as the city's (the same count on the same starts) has that plan's count over many starts for its
 * end, and from its last check on its counts move toward that one, so the two plans agree where they're the same. end: the city plan's last check there.
 * today: B.trips[t].today; by, i: the view ("hood", -1 for the city); checks, plan: as checkRange()'s, each check with fast and sets. */
export const SMALL = 10;   // the page prints a smaller count as "Almost no change"
export function countSeries(today, plan, by, i, checks, end) {
  const own = [[0, 0, 0]], spent = [0], people = i < 0 ? today.hood.reduce((a, r) => a + r[2], 0) : today[by][i][2];
  for (const b of plan) {
    const x = own[own.length - 1].slice();
    for (const r of by === "district" ? b[6] : b[5]) if (i < 0 || r[0] === i) {
      const light = r.length < 4, q = (light ? r[1] : r[3]) || 0, other = light ? r[2] : r[5];
      x[0] += q; x[1] += (light ? 0 : r[4]) || 0; x[2] += other == null ? q : other;
    }
    own.push(x); spent.push(spent[spent.length - 1] + b[2]);
  }
  const last = own[own.length - 1], L = (checks || []).filter((c) => c.sets).map((c) => ({ c, n: allocate(plan, c.budget).n })).filter((x) => x.n > 0)
    .map(({ c, n }) => { const v = [c.fast[1], ...c.sets]; return { n, off: [Math.min(...v) - c.fast[0], Math.max(...v) - c.fast[0]], top: Math.max(...v) }; });
  const most = Math.min(people, Math.max(last[0], last[2], ...L.map((x) => x.top))), at = [], high = [0, 0, 0];
  own.forEach(([p, m, q], n) => {
    const k = L.findIndex((c) => c.n >= n), y = L[k], x = y ? L[k - 1] : L[L.length - 1];
    let off = [0, 0];
    if (x && y) { const t = (spent[n] - spent[x.n]) / (spent[y.n] - spent[x.n]); off = x.off.map((v, z) => v + t * (y.off[z] - v)); }
    else if (y) off = y.off.map((v) => v * spent[n] / spent[y.n]);
    else if (x) off = x.off;
    const held = [p, Math.max(0, Math.min(p, q, p + off[0])), Math.min(most, Math.max(p, q, p + off[1]))].map((v, z) => (z === 1 ? Math.min(people, v) : (high[z] = Math.min(people, Math.max(high[z], v)))));
    at.push({ people: held[0], minutes: p > 0 ? held[0] * m / p : 0, lo: Math.min(held[0], held[1]), hi: Math.max(held[0], held[2]), own: p });
  });
  for (let n = at.length - 2; n >= 0; n--) at[n].lo = Math.min(at[n].lo, at[n + 1].lo);   // the lowest can't be over what more money is sure of
  const far = (checks || []).filter((c) => c.many != null).map((c) => ({ c, n: allocate(plan, c.budget).n })).filter((x) => x.n > 0);
  // Under the city's plan a count is scaled to the counts over many starts: between two budgets that have one it goes from the first to the second as
  // our own count does, so it holds still while no new bus reaches the area. Below the first and above the last it keeps that one's ratio, or the
  // city's where we count under SMALL people. The city's is one number. With a tested budget left out, an area's can miss it by three times, so between
  // two its range runs from the one count to the other, and past the last it's one number, called rough. An area's own plan has the same range between
  // two and isn't scaled outside them, and past the last its low end is that one's count, since no run shows a higher one
  const R = far.map(({ c, n }) => ({ n, p: at[n].people, q: c.many, own: c.lean == null, r: c.lean == null ? 1 : at[n].people >= SMALL ? c.many / at[n].people : c.lean }));
  if (R.length) at.forEach((x, n) => {
    const k = R.findIndex((y) => y.n >= n), b = k < 0 ? null : R[k], a = k < 0 ? R[R.length - 1] : k ? R[k - 1] : null, p = x.people;
    const q = !a || !b ? p * (a || b).r : b.p > a.p ? a.q + (b.q - a.q) * (p - a.p) / (b.p - a.p) : a.q;
    x.ratio = p > 0 ? q / p : (b || a).r; x.people = q;
    for (const z of ["minutes", "lo", "hi"]) x[z] *= x.ratio;
    if (i >= 0 && a && b) { x.lo = Math.min(a.q, b.q); x.hi = Math.max(a.q, b.q); x.between = true; }
    else if (a && a.own) { x.lo = Math.min(q, a.q); x.past = true; }
    else if (a) x.lo = x.hi = q;
    if (a && b || far[0].c.lean != null) x.scaled = true;
  });
  for (const { c, n } of far) at[n] = { ratio: at[n].ratio, people: c.many, minutes: c.many * (own[n][0] > 0 ? own[n][1] / own[n][0] : 0), lo: c.many, hi: c.many, own: at[n].own, many: true };
  if (end && end.many != null && last[0] >= SMALL && Math.abs(last[0] - end.fast[0]) < 0.5) {
    const from = Math.max(0, ...(checks || []).map((c) => allocate(plan, c.budget).n)), z = at.length - 1, q = end.many, a = at[from], A = a.people, b = at[z].people;
    if (z > from) for (let n = from + 1; n <= z; n++) {
      const x = at[n], now = b > a.own ? A + (q - A) * Math.max(0, x.people - a.own) / (b - a.own) : q, k = x.people > 0 ? now / x.people : 1;
      for (const f of ["people", "minutes", "lo", "hi", "ratio"]) if (x[f] != null) x[f] *= k;
      if (x.ratio == null) x.ratio = k;
      if (!x.between) x.scaled = true;
    }
    at[z] = { ...at[z], people: q, lo: q, hi: q, many: true };
  }
  return { at, of: people };
}
/** The count of faster trips to show at one budget: {people, minutes, lo, hi, of}, of being everyone there. series: the view's countSeries(); n: the plan's purchases so far;
 * edited: [our count, its minutes] with the reader's line edits, or null; an edit moves the lowest and highest by as much as it moves our count. */
export function fasterCount(series, n, edited) {
  const s = series.at[n];
  if (!edited) return { people: s.people, minutes: s.minutes, lo: s.lo, hi: s.hi, of: series.of, ...(s.many && { many: true }), ...(s.scaled && { scaled: true }), ...(s.between && { between: true }), ...(s.past && { past: true }) };
  const by = (edited[0] - s.own) * (s.ratio || 1), f = (x) => Math.max(0, x + by);
  return { people: f(s.people), minutes: edited[0] > 0 ? f(s.people) * edited[1] / edited[0] : 0, lo: f(s.lo), hi: f(s.hi), of: series.of };
}
/** How sure a count of faster trips is: "one", a single figure, where the highest count we have of the plan is no more than STEADY times the lowest or
 * they're within 10 people of each other; "unknown" where it's over UNKNOWN times, unless even the highest is under LOW of the people there, since "0 to 120" of 23,000 says
 * it's very few; else "range". The limits are our choice. c: fasterCount()'s. */
export const STEADY = 1.25, UNKNOWN = 5, LOW = 0.05;
export function countKind(c) {
  return c.hi - c.lo <= 10 || c.hi <= STEADY * c.lo ? "one" : c.hi > UNKNOWN * c.lo && !(c.hi < LOW * c.of) ? "unknown" : "range";
}
/** A count's words by its kind: "About 640", "1,100 to 2,700" or "We don't know". */
export function countWords(c, kind) {
  const f = (x) => twoFigures(x).toLocaleString("en-US");
  return kind === "unknown" ? "We don't know" : kind === "range" && f(c.lo) !== f(c.hi) ? f(c.lo) + " to " + f(c.hi) : aboutCount(c.people);
}
/** The one figure the map shades and labels an area by: its count, or the low end of its range where the count isn't steady, since counts from few
 * starts lean high. */
export function lowOf(c, kind) { return kind === "range" ? c.lo : c.people; }
/** What an area's label on the map says: one percent, with "*" after it where it's the low end of a range, or "<2%" for a range that starts near
 * nothing and ends under 2%. people: everyone there. */
export function areaShare(c, kind, people) {
  if (kind === "range" && c.lo < 0.005 * people) return "<" + (Math.floor(100 * c.hi / people) + 1) + "%";
  const x = lowOf(c, kind), one = shareLabel(x / people, x);
  return kind === "range" && one ? one + "*" : one;
}
/** Where a line's next number badge goes, clear of what's there already, or null. parts: the line's strokes, in pixels; w, h: the badge;
 * taken: boxes [x, y, w, h] by their middles, which the new one joins; mine: the line's badges so far, each at least apart pixels away.
 * It sits on the line, its longest stroke first. A line with no number yet and no clear spot gets one beside it, touching. */
export function badgeSpot(parts, w, h, taken, mine, apart) {
  const long = (L) => L.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - L[i][0], p[1] - L[i][1]), 0), at = (L, d) => {
    for (let i = 1; i < L.length; i++) { const s = Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]); if (d <= s && s > 0) return [0, 1].map((z) => L[i - 1][z] + d / s * (L[i][z] - L[i - 1][z])); d -= s; }
    return L[L.length - 1];
  };
  const on = parts.slice().sort((a, b) => long(b) - long(a)).flatMap((L) => [0.25, 0.75, 0.5, 0.15, 0.85, 0.35, 0.65, 0.05, 0.95, 0.45, 0.55, 0.1, 0.9, 0.2, 0.8, 0.3, 0.7, 0.4, 0.6, 0, 1].map((f) => at(L, f * long(L))));
  const beside = mine.length ? [] : on.flatMap(([x, y]) => [[x + w / 2, y], [x - w / 2, y], [x, y - h / 2], [x, y + h / 2]]);
  const p = on.concat(beside).find((p) => mine.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= apart) && taken.every((b) => Math.abs(p[0] - b[0]) >= (w + b[2]) / 2 || Math.abs(p[1] - b[1]) >= (h + b[3]) / 2));
  if (p) taken.push([p[0], p[1], w, h]);
  return p || null;
}
/** How wide a label's longest line is on the map, in ems of Noto Sans Bold, its font there. */
export function labelEms(text) {
  const w = { "%": 0.9, "'": 0.29, " ": 0.26, f: 0.39, t: 0.43, w: 0.87, D: 0.74 };
  return Math.max(...text.split("\n").map((t) => [...t].reduce((a, c) => a + (w[c] || (/\d|\*|</.test(c) ? 0.57 : 0.64)), 0)));
}
/** Where in an area a label w by h pixels fits without crossing its edge, as near as can be to the point farthest inside, or null where it fits nowhere.
 * rings: the area's, in pixels; at: that point. */
export function labelSpot(rings, at, w, h) {
  const clear = (x, y) => {
    let inside = false;
    const l = x - w / 2, r = x + w / 2, t = y - h / 2, b = y + h / 2;
    for (const R of rings) for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
      const [ax, ay] = R[j], [bx, by] = R[i];
      if (ay > y !== by > y && x < ax + (y - ay) / (by - ay) * (bx - ax)) inside = !inside;
      let u = 0, v = 1;   // the part of this edge within the box, if any
      for (const [p, q] of [[ax - bx, ax - l], [bx - ax, r - ax], [ay - by, ay - t], [by - ay, b - ay]]) {
        if (p === 0) { if (q < 0) { u = 2; break; } } else if (p < 0) u = Math.max(u, q / p); else v = Math.min(v, q / p);
      }
      if (u <= v) return false;
    }
    return inside;
  };
  if (clear(at[0], at[1])) return at;
  const all = rings.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), N = 32;
  if (x1 - x0 < w || y1 - y0 < h) return null;
  const spots = [];
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) { const x = x0 + (x1 - x0) * i / N, y = y0 + (y1 - y0) * j / N; spots.push([x, y, (x - at[0]) ** 2 + (y - at[1]) ** 2]); }
  const s = spots.sort((a, b) => a[2] - b[2]).find((p) => clear(p[0], p[1]));
  return s ? [s[0], s[1]] : null;
}
/** How far a count swings with the starting minutes in a view routed at many starts: the widest over the narrowest of its blocks of four. */
export const swingOf = (fours) => Math.max(...fours) / Math.min(...fours);
/** The lowest and highest a gain could be by the full checks: {lo, hi, exact, ran}, in people, or null where no check
 * says. checks: one view's checked budgets, smallest first, each {budget, v: [the page's gain, the full check's average,
 * its lowest run, its highest]}; plan: the view's purchases; gain: the page's gain at `dollars`. A check is of what a
 * plan buys, so a budget that buys the same buses as a checked one has that check's range (exact), and one between two
 * checked plans is read off a straight line by the money each one spends. Under the first check, or past the last,
 * there's no range: nothing spent is a true zero, but nobody ran it, and a line from it would claim a check. The range
 * always holds the page's own gain; ran is the checks' own range where it had to stretch to do so, else null. */
export function checkRange(checks, plan, dollars, gain) {
  const a = allocate(plan, dollars);
  if (!a.n || !checks) return null;
  let below = null;
  const hold = (x, y, exact) => {
    const own = Math.round(gain), lo = Math.round(x), hi = Math.round(y);
    return { lo: Math.min(own, lo), hi: Math.max(own, hi), exact, ran: own < lo || own > hi ? [lo, hi] : null };
  };
  for (const c of checks) {
    const b = allocate(plan, c.budget);
    if (!b.n) continue;
    if (b.n === a.n) return hold(c.v[2], c.v[3], true);
    if (b.n > a.n) {
      if (!below) return null;
      const s = (a.spent - below.spent) / (b.spent - below.spent), line = (i) => below.v[i] + s * (c.v[i] - below.v[i]);
      return hold(line(2), line(3), false);
    }
    below = { spent: b.spent, v: c.v };
  }
  return null;
}
/** The gain as the planner prints it, one form everywhere: "+7 to +40" where the full checks give a range, "Too uncertain
 * to tell" where that range goes below zero, "Almost no change" where every figure is under 10 people, and "about +38, rough
 * estimate" where no check covers it, any line edit included. r: checkRange()'s; bought: anything bought or edited. Returns {kind, big,
 * small, range, ran, own, unsure, tiny}: own and ran are the page's gain and the checks' own range, in the same words;
 * unsure, nothing can be said of who gains; tiny, the change is under 10 people either way. */
export function gainView(gain, r, bought, edited) {
  const f = (x) => (x > 0 ? "+" : x < 0 ? "\u2212" : "") + Math.abs(x).toLocaleString("en-US"), own = f(Math.round(gain)), few = (x) => Math.abs(Math.round(x)) < 10;
  const lo = r ? twoFigures(r.lo) : 0, hi = r ? twoFigures(r.hi) : 0;
  const to = (x, y) => (x === y ? f(x) : f(x) + " to " + f(y)), G = { big: "No change yet", own, range: "", ran: "", unsure: false, tiny: false };
  if (!bought) return { ...G, kind: "none" };
  if (edited || !r) return few(gain) ? { ...G, kind: "unchecked", big: "Almost no change", tiny: true } : { ...G, kind: "unchecked", big: "about " + f(twoFigures(gain)) };
  const tiny = few(r.lo) && few(r.hi);
  return { ...G, kind: r.exact ? "checked" : "between", big: tiny ? "Almost no change" : r.lo < 0 ? "Too uncertain to tell" : lo === hi && r.lo !== r.hi ? "about " + f(lo) : to(lo, hi), range: to(r.lo, r.hi), ran: r.ran ? to(r.ran[0], r.ran[1]) : "", unsure: r.lo < 0 && !tiny, tiny };
}
/** A count of people to about two figures, 21,665 as 22,000 and 432 as 430, and whole under a hundred: the most our counts
 * can carry. */
export function twoFigures(x) {
  const n = Math.round(Math.abs(x)), step = n >= 100 ? Math.pow(10, String(n).length - 2) : 1;
  return (x < 0 ? -1 : 1) * Math.round(n / step) * step + 0;
}
/** A count of people as the headline prints it: "About 22,000", "About 430", as it is under a hundred, and "Almost no change"
 * under 10. */
export function aboutCount(x) {
  const n = Math.round(x);
  return n < 10 ? "Almost no change" : (n >= 100 ? "About " : "") + twoFigures(n).toLocaleString("en-US");
}
/** What stands under a line's name: whether it runs at rush hours alone, the buses it runs at its busiest hour now, and its
 * riders. L: {weekday, rush}; peak: today's buses, or null where we have none. */
export function lineNote(L, peak) {
  return [L && L.rush ? "rush hours" : "", peak ? peak + " now" : "", L && L.weekday ? L.weekday.toLocaleString("en-US") + " weekday rides" : ""].filter(Boolean).join(", ");
}
/** What an area's label on the map says: nothing where no one's trip gets faster, "<1%" where a few people's do. share: 0 to 1;
 * people: how many. */
export function shareLabel(share, people) {
  return Math.round(people) < 1 ? "" : share < 0.005 ? "<1%" : Math.round(100 * share) + "%";
}
/** Whose line it is, at one budget: most of these people's biggest saving comes from one line, and it has more of them than riders. M: budget.json's
 * opening, {budget, cut, top}; rides: that line's weekday rides. "" where no line has over half of them. */
export function topLine(M, rides) {
  const [line, people] = M.top[0], all = M.cut.find((c) => c[0] === 1)[1];
  return people > all / 2 ? "Most gain from the " + line + (people > rides ? ", and many don't ride it today" : "") + "." : "";
}
/** The one line for a figure we're less sure of, or "". edited: lines changed by hand; tested: this very plan was checked; kind: countKind()'s;
 * few: it was checked at eight start times and not at many, as an area's own plans and students' are, so the line says how far those counts ran; c: fasterCount()'s. */
export function roughLine(edited, tested, kind, few, c) {
  return edited ? "We haven't tested this mix." : !tested ? "We haven't tested this budget." : kind !== "one" ? "Depends on when the buses start." : few && c && c.people >= 9.5 && twoFigures(c.lo) !== twoFigures(c.hi) ? `Our tests counted ${twoFigures(c.lo).toLocaleString("en-US")} to ${twoFigures(c.hi).toLocaleString("en-US")}.` : "";
}
/** The other plan's count for the same area, on the button that switches to it: always a figure, a range, or why there is none. thin: too few people live there. */
export function otherWords(name, city, c, kind, thin) {
  return `${name}, if ${city ? "spread citywide" : "spent here"}: ` + (thin ? "too few people to say" : kind === "unknown" ? "don't know" : kind === "range" ? countWords(c, kind).replace(" to ", "\u2013") : c.people < 9.5 ? "under 10" : twoFigures(c.people).toLocaleString("en-US"));
}
/** The slider's stops, in millions a year, one a position: every half million to $10 million and every million to $50
 * million over half its length, then steps that widen to max, the plan's end. A budget up to $22 million takes two
 * positions and a checked one seven, so a drag settles on a checked budget and the marks under the slider have room. One checked later (late) takes
 * two, so the marks that were there stay apart. */
export function sliderStops(max, checked, late = []) {
  const wide = (m) => (m === max ? 1 : late.includes(m) ? 2 : checked.includes(m) ? 7 : m <= 22 ? 2 : 1), held = (m) => Array(wide(m)).fill(m), low = [];
  for (let m = 0; m <= 50; m += m < 10 ? 0.5 : 1) low.push(...held(m));
  const more = [...checked, ...late].filter((m) => m > 50), n = low.length - more.reduce((a, m) => a + wide(m) - 1, 0), high = new Set(more);
  for (let i = 1; i <= n; i++) high.add(Math.round(50 * Math.pow(max / 50, Math.pow(i / n, 1.25))));
  high.delete(50);
  return low.concat(...[...high].sort((a, b) => a - b).map(held));
}
/** The slider's position for a budget: the middle of its stops, or the nearest stop to one it has no stop for. */
export function stopOf(stops, m) {
  let best = 0;
  stops.forEach((x, i) => { if (Math.abs(x - m) < Math.abs(stops[best] - m)) best = i; });
  return best + ((stops.lastIndexOf(stops[best]) - best) >> 1);
}
/** What the money and the reader's line edits come to together: {rows: [{name, b, k, p, stops, edited}], buses, cost,
 * unpriced}. An edited line's setting takes the place of what the budget buys it. a: allocate()'s. */
export function purchases(a, edits, price) {
  const rows = [], names = new Set([...Object.keys(a.buses), ...Object.keys(edits)]);
  let buses = 0, cost = a.spent, unpriced = false;
  for (const name of names) {
    const e = edits[name], had = a.buses[name] || 0, b = e ? e.b || 0 : had, P = price[name];
    const x = { name, b, k: e && !P ? e.k : 1, p: e ? e.p : 0, stops: !!(e && e.stops), edited: !!e };
    buses += b;
    if (P && P.cost) cost += (b - had) * P.cost; else if (b) unpriced = true;
    if (x.k > 1 || x.p > 0 || x.stops) unpriced = true;
    if (b || x.k > 1 || x.p > 0 || x.stops) rows.push(x);
  }
  rows.sort((x, y) => y.edited - x.edited || y.b - x.b || x.name.localeCompare(y.name, "en", { numeric: true }));
  return { rows, buses, cost: Math.max(0, cost), unpriced };
}
/** Whether the students' full check counts: today's school trips, started where the check starts them, have to match the
 * map's minutes within a minute for 95% of trips. R.students: [trips, of them within a minute]. */
export const studentsChecked = (R) => R.students[1] / R.students[0] >= 0.95;
export const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;

/** People free to choose with Muni alone on offer, by trip type ("w" commute, "h" high school), split by car at home:
 * the build's own count (index.json commute and high). */
export function tally(D, mins) {
  const T = { w: { all: 0, yes: 0, carless: 0, carlessYes: 0 }, h: { all: 0, yes: 0, carless: 0, carlessYes: 0 } };
  D.pairs.forEach((p, k) => {
    const [t, n, , , , cl] = p, f = pairShare(D, p, mins[k], 0);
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
  D.pairs.forEach((p, k) => {
    const [t, n, , , , cl, o] = p;
    if (t !== trip) return;
    const f = pairShare(D, p, mins[k]);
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

/** What a plan can't use of a budget, in words, or "" where it can use it all or all but what rounding hides: name is the
 * area's, or null citywide, and plan its purchases, which end at three times today's buses or where one more helps nobody.
 * What it can use is given to two figures. m: millions a year. Before its end, a plan that leaves more than UNSPENT of the
 * budget says what it spends, since its next step costs more than what's left. */
export const UNSPENT = 0.1;
export function leftOver(name, plan, m) {
  const end = plan.reduce((a, b) => a + b[2], 0) / 1e6, who = name == null ? "The city" : name;
  if (!(m > end + 1e-9)) {
    const spent = allocate(plan, m * 1e6).spent / 1e6;
    return spent > 0 && spent < (1 - UNSPENT) * m - 1e-9 ? `This plan spends $${+spent.toFixed(1)} million. The next step costs more than what's left.` : "";
  }
  if (!plan.length) return "None of it is spent.";
  const use = +end.toPrecision(2);
  return use < m ? `${who} can use about ${use >= 1000 ? `$${use / 1000} billion` : `$${use} million`}. The rest isn't spent.` : "";
}
/** The plans in two parts, so the page opens light: {first, later}. first is the budget file with each area's own plan giving only that area's own
 * figures; later[by][id] is [what each purchase of its commuter plan does for other areas, the same for students], which only the map's other
 * areas need. joinPlan() puts one back: nothing is rounded or lost. */
export function splitPlans(B) {
  const first = structuredClone(B), later = { hood: {}, district: {} };
  for (const by of ["hood", "district"]) for (const id of Object.keys(B.trips.w.plans[by])) later[by][id] = ["w", "h"].map((t) => first.trips[t].plans[by][id].map((b) => {
    const k = by === "hood" ? 5 : 6, others = b[k].filter((r) => r.length < 4); b[k] = b[k].filter((r) => r.length >= 4); return others;
  }));
  return { first, later };
}
export function joinPlan(B, by, id, parts) {
  ["w", "h"].forEach((t, j) => B.trips[t].plans[by][id].forEach((b, n) => { const k = by === "hood" ? 5 : 6; b[k] = b[k].concat(parts[j][n]); }));
}
/** Why an area's own plan shows fewer faster trips than the city's plan gives it, or "". own, city: [faster trips, people with a new
 * safe alternative]; part: the own plan leaves money unspent, which the page says elsewhere. Plans are picked for the second figure. */
export function whyFewer(own, city, part) {
  if (!(twoFigures(own[0]) < twoFigures(city[0]))) return "";
  return own[1] >= city[1] - 0.05 ? "Buses are picked for trips that compete with driving, not for the most faster trips." : part ? "" : "This area's own plan did better at the start times we picked it on.";
}
/** The line past the largest budget we tested, `tested` in millions a year: what Muni ran at its busiest hour (peak) and what
 * we haven't checked, or "" up to it. The money that counts is what's spent, plan's or with the reader's edits (cost, dollars). */
export function fleetNote(plan, m, cost, tested, peak) {
  const end = plan.reduce((a, b) => a + b[2], 0) / 1e6, used = Math.max(Math.min(m, end), cost / 1e6);
  return used > tested + 1e-9 ? `Muni ran ${peak} buses at its busiest hour in 2025. We haven't checked whether it has the buses or operators for this.` : "";
}
/** How far line edits go past the budget, "$12 million over your budget", or "" within it. cost: dollars a year; m: millions. */
export function overBudget(cost, m) {
  const x = cost / 1e6 - m;
  return x < 0.05 ? "" : `$${x < 10 ? +x.toFixed(1) : Math.round(x).toLocaleString("en-US")} million over your budget`;
}
/** The cost line's words where the slider already says what the plan uses: what buying the buses adds. */
export function buyLine(n, buy) {
  const x = n * buy / 1e6;
  return `Buying ${n === 1 ? "it" : "them"} could add up to $${x < 10 ? x.toFixed(1) : Math.round(x)}M a year`;
}
/** What n buses cost a year, in words: run is the dollars a year to run them, which the slider sets, and buy what buying one
 * adds a year. The most is with every one bought. */
export function costLine(run, n, buy) {
  const f = (x) => (x >= 999.95e6 ? "$" + (x / 1e9).toFixed(2) + "B" : "$" + (x / 1e6).toFixed(1) + "M");
  return `${f(run)} a year to run, up to ${f(run + n * buy)} with buying ${n === 1 ? "it" : "them"}`;
}
/** What n buses cost a year as "$21.6M to $24.0M": run is the dollars a year to run them. The low end buys
 * only the buses past the spare ones Muni has, at buy a year each, and the high end buys every one. */
export function costRange(run, n, buy, spare) {
  const f = (x) => (x >= 999.95e6 ? "$" + (x / 1e9).toFixed(2) + "B" : "$" + (x / 1e6).toFixed(1) + "M");
  return n ? f(run + Math.max(0, n - spare) * buy) + " to " + f(run + n * buy) : f(run);
}

/** Two parts of one figure as whole numbers that add up to it rounded: a, and total less a. Where rounding each would
 * miss by one, the part nearer the halfway point gives way. */
export function wholeParts(total, a) {
  const b = total - a, T = Math.round(total), x = Math.round(a), y = Math.round(b);
  return x + y === T ? [x, y] : Math.abs(a - (T - y)) <= Math.abs(b - (T - x)) ? [T - y, y] : [x, T - x];
}
/** The breakdown by car at home, on the headline's measure: each group's people with a safe alternative today, out of
 * everyone in it, the plan's gain for them, and how full its bar is with that gain, 0 to 1. base and now: [free, of them
 * with no car, commuters, of them with no car], today and with the plan. The two groups' counts and gains, whole
 * numbers, add up to the headline's. */
export function groups(base, now) {
  const yes = wholeParts(base[0], base[1]), all = wholeParts(base[2], base[3]), gain = wholeParts(now[0] - base[0], now[1] - base[1]);
  const full = [base[3] ? now[1] / base[3] : 0, base[2] > base[3] ? (now[0] - now[1]) / (base[2] - base[3]) : 0];
  return ["No car at home", "Has a car"].map((name, i) => ({ name, yes: yes[i], all: all[i], gain: gain[i], full: full[i] }));
}

/** The result's heading: whose figures they are, and whose plan. name null is citywide. The money is spent on the area's own
 * residents when one is picked (Bryan, 2026-12-06: "If I'm focusing on a district or neighborhood, I want the most effective
 * changes focused on that neighborhood"), and the heading says so, since the same area reads lower under the city's plan
 * (city: that plan is the one shown). */
export function areaLabels(name, edited, city) {
  return name == null ? "Citywide" + (edited ? ", with your edits" : "") : edited ? name + ", with your edits" : name + (city ? ", if spread citywide" : ", if spent here");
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
 * changes as numbers (at each routed frequency level) and the part of its share that no Muni time changes; the
 * minutes are pairMinutes()'s and the share pairShare()'s, which a test holds them to. keep(A, k): only the trips it
 * passes count, as an area's own residents'. */
function engine(areas, price, trip, keep) {
  const names = [...new Set(areas.flatMap((A) => A.D.lines.map((l) => l.name)))].filter((x) => price[x]).sort();
  const at = Object.fromEntries(names.map((x, i) => [x, i]));
  const max = names.map((x) => Math.floor(2 * price[x].peak + 1e-9));   // k = 3, the library's top level
  const n = names.map(() => 0), byLine = names.map(() => []);
  let weights = null;   // per line, at each count of buses, the two routed frequency levels it sits between and their weights: [i, w, j, v]
  for (const A of areas) {
    const D = A.D, FL = D.levels.freq, { slope } = D.rule, centre = D.rule.centres[trip];
    weights ||= names.map((nm, i) => {
      return Array.from({ length: max[i] + 1 }, (_, b) => {
        const [p, q] = b ? lineParts("", { k: busK(b, price[nm].peak), p: 0 }, D.levels)[0].map(([id, w]) => [FL.findIndex((z) => id === `:f${z}`), w]) : [];
        return [...(p || [0, 0]), ...(q || [0, 0])];
      });
    });
    const mine = new Map();
    for (const l of [...D.lines].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
      if (!(l.name in at)) continue;
      const ks = new Set();
      for (const lv of FL) for (const k of A.M[`${l.id}:f${lv}`]?.keys() ?? []) if (D.pairs[k][0] === trip && D.pairs[k][2] > 0 && (!keep || keep(A, k))) ks.add(k);
      for (const k of ks) { if (!mine.has(k)) mine.set(k, []); mine.get(k).push(l); }
    }
    for (const [k, ls] of [...mine].sort((x, y) => x[0] - y[0])) {
      const [, people, car, muni, r0, cl, o, alt, wait] = D.pairs[k];
      const lvs = [], mins = [], tail = [];
      if (alt) for (let i = 0; i < alt.length; i += 2) { lvs.push(alt[i]); mins.push(alt[i + 1]); }
      for (let i = lvs.length - 1, t = 0; i >= 0; i--) tail[i] = t += (lvs[i] - (lvs[i + 1] || 0)) * pCurve(Math.max(mins[i], 0) / car, centre, slope);
      const T = { ai: areas.indexOf(A), people, cl, car, wait, saved: 0, muni: anchor(D, D.pairs[k]), off: 0, floor: 0, centre, slope, lvs, mins, tail, dist: D.odist ? D.odist[o] : "",
        lines: ls.map((l) => at[l.name]), d: [], f: 0 };
      for (const l of ls) T.d.push(FL.map((z) => delta(A.M, `${l.id}:f${z}`, k, r0)));
      if (muni == null) { T.floor = shareOf(T, null); T.off = T.floor - shareOf(T, T.muni); }   // over the hour today: pairShare()'s count
      T.f = shareAt(T, -1, 0);
      T.lines.forEach((i, q) => byLine[i].push([T, q]));
    }
  }
  /** the minutes a trip saves with b buses on its line q and every other line as it stands (q -1: every line as it stands) */
  function savedAt(T, q, b) {
    const ds = [];
    for (let j = 0; j < T.lines.length; j++) { const i = T.lines[j], x = j === q ? b : n[i]; if (x) { const [a, w, c, v] = weights[i][x], d = T.d[j]; ds.push(w * d[a] + v * d[c]); } }
    return Math.min(T.wait, T.muni, -together(ds));
  }
  /** its share then */
  function shareAt(T, q, b) { return shareWith(T, savedAt(T, q, b)); }
  function shareWith(T, saved) { return Math.max(T.floor, T.off + shareOf(T, T.muni - saved)); }
  /** freeShare() at m Muni minutes, null for none */
  function shareOf(T, m) {
    let i = 0;
    while (i < T.mins.length && m != null && T.mins[i] >= m) i++;
    const pm = m == null ? 0 : pCurve(m / T.car, T.centre, T.slope);
    return i < T.mins.length ? ((100 - T.lvs[i]) * pm + T.tail[i]) / 100 : pm;
  }
  /** buys j buses on line i: [[area index, district, people, no car, people with a faster Muni trip, the minutes those save]]
   * over the trips it moves, each the change since the purchase before, faster trips as faster() counts them */
  function buy(i, j) {
    n[i] += j;
    const by = new Map();
    for (const [T] of byLine[i]) {
      const saved = savedAt(T, -1, 0), was = T.saved;
      if (saved === was) continue;
      let f;
      if (T.lines.length > 1) f = shareWith(T, saved);
      else {   // only this line moves the trip, so its share at each count of buses is worked out once for every plan
        const one = T.one ||= new Float64Array(max[i] + 1).fill(-1);
        f = one[n[i]] < 0 ? (one[n[i]] = shareWith(T, saved)) : one[n[i]];
      }
      const d = f - T.f, a = faster(was), b = faster(saved);
      T.f = f; T.saved = saved;
      if (!d && !a && !b) continue;
      const key = `${T.ai}|${T.dist}`, x = by.get(key) || [T.ai, T.dist, 0, 0, 0, 0];
      x[2] += T.people * d; x[3] += T.people * T.cl * d; x[4] += T.people * (b - a); x[5] += T.people * (b * saved - a * was); by.set(key, x);
    }
    return [...by.values()].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  }
  const all = [...new Set(byLine.flat().map(([T]) => T))], today = all.map((T) => T.f);
  /** back to no buses bought */
  function reset() { n.fill(0); all.forEach((T, i) => { T.f = today[i]; T.saved = 0; }); }
  return { names, at, max, n, byLine, shareAt, buy, reset };
}

/** Greedy allocation over every area at once: each step buys the bundle of buses on one line that frees the most people
 * per dollar, the gain worked out again after every purchase. A bundle of several buses stands for a run whose first
 * ones do less for the money than the whole, so from one line's state its bundles' gains a bus never rise. areas:
 * [{D, M}]; price: {line name: {peak, cost}}; stops when the best bundle frees under minGain people, or with toEnd goes on from
 * there until no bundle frees anyone: in a small area dozens of purchases each free a few hundredths of a person. Returns {buys:
 * [{line, buses, cost, gain, carless, areas: [[area index, district, people, no car]]}], buses, max}. */
export function greedyPlan(areas, price, { maxSteps = 100000, log = null, trip = "w", keep = null, minGain = 0.05, toEnd = false } = {}) {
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
  let least = minGain;
  for (let step = 0; step < maxSteps; step++) {
    let top = -1;
    for (let i = 0; i < names.length; i++) if (next[i] && next[i].gain >= least && (top < 0 || next[i].r > next[top].r + 1e-15)) top = i;
    if (top < 0 && toEnd && least > 0) { least = 0; continue; }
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
 * each purchase, [[area index, district, people, no car]] over every trip of the type its line moves, wherever the home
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

/** One neighborhood's commuters (or students) under a set of minutes, in all and by each home's district: {all: [free to
 * choose, of them with no car, people, of them with no car, people with a faster Muni trip, by faster(), the
 * minutes those save], dist: {district: [the same]}}. now: today's minutes. Each person counts once. */
export function tallySplit(D, mins, trip = "w", now = mins) {
  const all = [0, 0, 0, 0, 0, 0], dist = {};
  D.pairs.forEach((p, k) => {
    const [t, n, , , , cl, o] = p;
    if (t !== trip) return;
    const f = pairShare(D, p, mins[k]), d = D.odist[o], s = now[k] - mins[k], quick = faster(s);
    const x = dist[d] || (dist[d] = [0, 0, 0, 0, 0, 0]);
    for (const y of [all, x]) { y[0] += n * f; y[1] += n * cl * f; y[2] += n; y[3] += n * cl; if (quick) { y[4] += n * quick; y[5] += n * quick * s; } }
  });
  return { all, dist };
}

/** What a set of line edits changes in one neighborhood's figures against the budget alone: tallySplit()'s shape, as
 * differences, so it adds onto the budget's own rows for the neighborhood and for each of its homes' districts. */
export function editDelta(D, M, edits, buses, price, slug, trip = "w") {
  const now = scenario(D, M, { lines: {} });
  const a = tallySplit(D, scenario(D, M, editScenario(D, edits, buses, price, slug)), trip, now);
  const b = tallySplit(D, scenario(D, M, editScenario(D, null, buses, price, slug)), trip, now);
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

/** Every neighborhood's and district's row at a budget, [free, of them with no car, people, of them with no car, people
 * with a faster Muni trip, the minutes those save]: today's (budget.json's trips[trip].today) plus what the first n
 * purchases of plan P change in each. A purchase's faster trips are its change to the count with every purchase before it
 * in place, so each person counts once however many lines help them. An area's own plan has all four for that area, and only
 * the faster trips for the others, which the map shades by: their first figure stays at today's. */
export function budgetRows(today, P, n) {
  const F = { hood: today.hood.map((r) => r.concat(0, 0)), district: today.district.map((r) => r.concat(0, 0)) };
  for (let i = 0; i < n; i++) {
    for (const [key, rows] of [["hood", P[i][5]], ["district", P[i][6]]]) for (const r of rows) {
      const x = F[key][r[0]];
      if (r.length < 4) { x[4] += r[1]; continue; }
      x[0] += r[1]; x[1] += r[2] || 0; x[4] += r[3] || 0; x[5] += r[4] || 0;
    }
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
  if (i < 0) return F.hood.reduce((s, r) => s.map((x, k) => x + (r[k] || 0)), [0, 0, 0, 0, 0, 0]);
  return F[by === "district" ? "district" : "hood"][i];
}
