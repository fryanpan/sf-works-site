// Audits every crash card's drawing against its own words: is a walker the report puts in a crosswalk drawn in one?
//
//   node site/tests/crash-diagram-audit.mjs                 one card in four, by case number: what CI runs
//   node site/tests/crash-diagram-audit.mjs --all           every card (a few minutes)
//   ... --list 20                                           more examples of each failure
//   ... --cards <dir>                                       another set of card files
//   ... --drawn-by <file>                                   another copy of crash-cards.js, to compare; never fails
//
// Reads site/data/street-safety/cards/ and src/safety-map/crash-cards.js (CrashCards.layout), prints a count of each
// failure against the walkers it could have happened to, and writes nothing. Exits 1 when any share passes its CEILING;
// lower a ceiling when a change brings its count down, and never raise one without saying why in the commit.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const ALL = process.argv.includes("--all"), LIST = +(arg("--list") || 3), CARDS = arg("--cards") || path.join(SITE, "data/street-safety/cards");
const load = (f) => { const c = {}; vm.createContext(c); vm.runInContext(fs.readFileSync(f, "utf8") + "\nthis.C = CrashCards;", c); return c.C; };
const C = load(path.join(SITE, "src/safety-map/crash-cards.js")), OLD = arg("--drawn-by") ? load(arg("--drawn-by")) : null;

// The largest share of walkers each failure may have, in per cent.
const CEILING = {
  "in a crosswalk: not drawn in one": 0, "in a crosswalk: not walking along it": 0, "in a crosswalk: against the recorded direction": 0.4,
  "outside a crosswalk: drawn in one": 1.6, "crossing: ends in the road": 3, "crossing: walks off into a block": 0.1, "walker drawn on a vehicle": 0.25,
};
const BEAR = { N: 0, E: 90, S: 180, W: 270 };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const apart = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const compass = (a, b) => Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI;
const segDist = (p, a, b) => { const d = sub(b, a), L = dot(d, d), t = L ? Math.max(0, Math.min(1, dot(sub(p, a), d) / L)) : 0; return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]); };
const dense = (pts) => pts.flatMap((b, i) => { if (!i) return [b]; const a = pts[i - 1], n = Math.max(1, Math.ceil(Math.hypot(...sub(b, a)) / 2)); return Array.from({ length: n }, (_, j) => [a[0] + (b[0] - a[0]) * (j + 1) / n, a[1] + (b[1] - a[1]) * (j + 1) / n]); });
// The crosswalk reaches 4 px either side of its middle along the street, and from x.a to x.b across it.
const inside = (x, p, tol) => Math.abs(dot(sub(p, x.c), x.t)) <= 4 + tol && dot(sub(p, x.c), x.n) >= x.a - tol && dot(sub(p, x.c), x.n) <= x.b + tol;
const inked = (gp, kind) => { const [w, h] = kind === "walk" ? [4, 8.5] : kind === "bus" || kind === "truck" ? [8.5, 6] : [8, 5]; return [gp[0] - w, gp[1] - h, gp[0] + w, gp[1] + h]; };

const fails = {}, pool = {}, tally = { cards: 0, walkers: 0, starred: 0, marked: 0, "no direction recorded": 0, "no streets drawn": 0 }, examples = {};
for (const k of Object.keys(CEILING)) { fails[k] = 0; examples[k] = []; }
const seen = new Set();

export function audit(cr, L, words) {   // [[failure, party], ...] for one card; words: how each walker crossed
  const out = [], segs = (L.roads || []).flatMap((r) => r[1].slice(1).map((b, i) => [r[1][i], b]));
  const road = (p) => Math.min(...segs.map((s) => segDist(p, s[0], s[1])));
  cr.g.p.forEach((q, i) => {
    const it = L.items.find((x) => x.n === q.n);
    if (q.v !== "walk" || !it) return;
    const pts = dense(it.pts), a = it.pts[0], b = it.pts[it.pts.length - 1], how = words[i];
    const box = inked(it.gp, "walk");
    if (L.items.some((o) => { const v = cr.g.p.find((z) => z.n === o.n).v; if (o === it || v === "walk") return false; const c = inked(o.gp, v); return Math.max(0, Math.min(box[2], c[2]) - Math.max(box[0], c[0])) * Math.max(0, Math.min(box[3], c[3]) - Math.max(box[1], c[1])) > 10; })) out.push(["walker drawn on a vehicle", q.n]);
    if (!how || !segs.length) return;
    if (how === "in") {
      const on = L.xw.filter((x) => [it.gp, ...pts].some((p) => inside(x, p, 2))), along = on.filter((x) => { const g = apart(compass(a, b), compass([0, 0], x.n)); return Math.min(g, 180 - g) <= 30; });
      if (!on.length) out.push(["in a crosswalk: not drawn in one", q.n]);
      else if (!along.length) out.push(["in a crosswalk: not walking along it", q.n]);
      else if (along.some((x) => x.m)) out.marked = 1;
      if (apart(compass(a, b), BEAR[q.d]) > 62) out.push(["in a crosswalk: against the recorded direction", q.n]);
    } else if (L.xw.some((x) => x.m && pts.some((p) => inside(x, p, -1)))) out.push(["outside a crosswalk: drawn in one", q.n]);
    const end = road(b);
    if (end < L.R - 1) out.push(["crossing: ends in the road", q.n]);
    else if (end > L.R + 10 || !pts.some((p) => road(p) < 4)) out.push(["crossing: walks off into a block", q.n]);
  });
  return out;
}
export const spoken = (cr) => cr.pr.map((t) => /crossing in (the|a midblock) crosswalk/.test(t) ? "in" : /crossing outside a crosswalk/.test(t) ? "out" : "");

for (const y of fs.readdirSync(CARDS).filter((d) => /^\d{4}$/.test(d)).sort()) for (const f of fs.readdirSync(path.join(CARDS, y)).sort()) {
  const cards = JSON.parse(fs.readFileSync(path.join(CARDS, y, f), "utf8")).cards;
  for (const id of Object.keys(cards)) {
    const cr = cards[id];
    if (seen.has(id) || !cr.g.p.some((q) => q.v === "walk") || (!ALL && +id.slice(-3) % 4 !== 1)) continue;
    seen.add(id);
    const words = spoken(cr), L0 = C.layout(cr), L = OLD ? { ...OLD.layout(cr.g), xw: L0.xw } : L0;
    if (OLD) { OLD.slide(cr, [], {}); Object.assign(L, OLD.layout(cr.g), { xw: L0.xw }); }
    tally.cards++;
    cr.g.p.forEach((q, i) => {
      if (q.v !== "walk") return;
      tally.walkers++;
      const it = L.items.find((x) => x.n === q.n), how = words[i];
      const count = (k) => { pool[k] = (pool[k] || 0) + 1; };
      if (how && !q.d) tally["no direction recorded"]++;
      if (!it) return;
      count("walker drawn");
      if (it.star) tally.starred++;
      if (how && !L.roads) tally["no streets drawn"]++;
      if (how && L.roads) { count("crossing"); count(how === "in" ? "in a crosswalk" : "outside a crosswalk"); }
    });
    const out = audit(cr, L, words);
    if (out.marked) tally.marked++;
    for (const [k, n] of out) { fails[k]++; if (examples[k].length < LIST) examples[k].push(`${id} party ${n}`); }
  }
}
console.log(`${tally.cards} cards with a walker, ${tally.walkers} walkers; crossers left out: ${tally["no direction recorded"]} with no direction recorded (listed below the drawing), ${tally["no streets drawn"]} on cards with no streets drawn`);
console.log(`${tally.starred} walkers starred; ${tally.marked} cards draw one in a marked crosswalk (the rest on the unmarked crossing a corner has by law)`);
let bad = 0;
for (const k of Object.keys(CEILING)) {
  const of = pool[k.split(":")[0]] || pool["walker drawn"], pc = 100 * fails[k] / of, over = !OLD && pc > CEILING[k];
  bad += over;
  console.log(`${over ? "FAIL" : "  ok"}  ${k}: ${fails[k]} of ${of} (${pc.toFixed(2)}%, ceiling ${CEILING[k]}%)${examples[k].length ? "  e.g. " + examples[k].join(", ") : ""}`);
}
// The two crashes Bryan pointed at.
if (!OLD) for (const [id, file, want] of [["250442101", "2025/19-7", (cr, L) => { const w = L.items.find((x) => x.n === 2), x = L.xw.find((z) => z.m && z.c[0] < 0 && z.c[1] < 0 && Math.hypot(...z.c) < 40), d = compass(w.pts[0], w.pts[w.pts.length - 1]);
  return x && dense(w.pts).some((p) => inside(x, p, 0)) && apart(d, 225) < 5 && dense(L.items.find((z) => z.n === 1).pts).some((p) => inside(x, p, 0)); }],   // southwest in the crosswalk over 6th St north of Howard, and the driver's arrow through it
  ["240407535", "2024/19-7", (cr, L) => { const w = L.items.find((x) => x.n === 1); return dense(w.pts).some((p) => Math.hypot(...p) < 2) && apart(compass(w.pts[0], w.pts[w.pts.length - 1]), 315) < 5; }]]) {   // across Harrison at the point
  const cr = JSON.parse(fs.readFileSync(path.join(CARDS, file + ".json"), "utf8")).cards[id], L = C.layout(cr), out = audit(cr, L, spoken(cr));
  const ok = !out.length && want(cr, L);
  bad += !ok;
  console.log(`${ok ? "  ok" : "FAIL"}  ${id} ${out.map((o) => o[0]).join("; ")}`);
}
process.exit(bad ? 1 : 0);
