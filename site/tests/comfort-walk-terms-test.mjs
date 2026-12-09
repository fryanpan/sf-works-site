#!/usr/bin/env node
// Where a corner's walking grade comes from (tools/travel/comfort-map.html gradeTerms(), and the tiles'
// crossing cells). Bryan, 2026-12-09, on the comfort map's walking grades: "Also tool should show where the grade comes
// from and how each element in the details affect the grade". Checks that every graded crossing in the published tiles
// carries its score on its own model's scale (the Highway Capacity Manual's at a signal, Jensen 2012's elsewhere) and
// each input's points, that the points add to the score within 0.01 and the score sits in its grade's band on that
// model's cutoffs, and that the panel prints a row per input with its points, then the score and the band.
//
//   node site/tests/comfort-walk-terms-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const DIR = path.join(ROOT, "site", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p), "utf8"));
const meta = read("meta.json");
const models = meta.walk_grades && meta.walk_grades.models;
assert.deepEqual(models.signal.cuts, [2, 2.75, 3.5, 4.25, 5], "meta.json carries the HCM 2010 grade bands");
assert.equal(models.signal.calmer, "lower");
assert.deepEqual(models.crossing.cuts, [1.8957, 0.238, -0.9503, -2.0246, -3.4307], "and Jensen 2012's edges on his utility");
assert.equal(models.crossing.calmer, "higher");
const band = (s, m) => {
  const md = models[m], lo = md.calmer === "lower";
  let g = 0; while (g < md.cuts.length && (lo ? s > md.cuts[g] + 0.005 : s < md.cuts[g] - 0.005)) g++; return g;
};

// ---- the data: every graded crossing carries terms that add up ----
const blocks = read("blocks.json");
let graded = 0, n = 0;
const INPUTS = { signal: ["base", "lanes", "turns", "traffic", "wait", "older"], crossing: ["base", "traffic", "marked"] };
for (const t of blocks.tiles) {
  const tile = read("tiles", t + ".json");
  for (const [node, cd] of Object.entries(tile.c)) {
    for (const r of cd.r) {
      const x = r[5];
      if (!x || x[1] == null) continue;
      graded++;
      const f = x[3] || {}, terms = f.terms;
      assert.ok(terms, `corner ${node}: a graded crossing carries its terms`);
      assert.deepEqual(terms.pts.map((q) => q[0]), INPUTS[terms.model], `corner ${node}: the ${terms.model} model's inputs, in order`);
      const sum = terms.pts.reduce((a, q) => a + q[1], 0);
      assert.ok(Math.abs(sum - terms.score) <= 0.01, `corner ${node}: points add to the score (${sum.toFixed(3)} vs ${terms.score})`);
      const g = band(terms.score, terms.model), cuts = models[terms.model].cuts;
      assert.ok(Math.abs(g - x[1]) <= (Math.min(...cuts.map((c) => Math.abs(c - terms.score))) < 0.01 ? 1 : 0),
        `corner ${node}: score ${terms.score} sits in grade ${"ABCDEF"[x[1]]}'s band`);
      n++;
    }
  }
}
assert.ok(graded > 1000, `${graded} graded crossings in the tiles`);
console.log(`ok   ${n} graded crossings carry terms that add to their score`);

// ---- the panel: a row per input with its points, then the score and its band ----
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
const m = tpl.match(/  function gradeTerms\(x, r\) \{[\s\S]*?\n  \}/);
assert.ok(m, "the template has gradeTerms()");
assert.ok(/reasonRows\(L\) \+ m\[5\]/.test(tpl), "each crossing's open row prints its points table");
assert.ok(/if \(f\.terms\) return L;/.test(tpl), "with terms, the inputs print once, in the points table");
const ctx = {
  GRADES: ["A", "B", "C", "D", "E", "F"], D: { meta: { walk_grades: { models }, periods: [{ id: "am", label: "weekday AM peak, 7 to 9" }], period_default: "am" } },
  tod: "am",
  esc: (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
  fmt: (v) => Number(v).toLocaleString("en-US"),
  perMin: (vph) => { const mm = vph / 60; return mm < 10 ? String(Math.round(mm * 10) / 10) : String(Math.round(mm)); },
};
vm.createContext(ctx);
const mo = tpl.match(/  function olderShare\(c, s, src\) \{[\s\S]*?\n  \}\n/);
assert.ok(mo, "the template has olderShare()");
vm.runInContext(mo[0] + m[0] + "\nthis.gradeTerms = gradeTerms;", ctx);
const rowsOf = (html) => [...html.matchAll(/<span>([^<]*)<\/span><span class='pv'>([^<]*)<\/span><span class='pt'>([^<]*)<\/span>/g)].map((q) => q.slice(1));

// a signal crossing: Broadway crossed at Stockton St, as lib/walk_comfort.py scores it
const sig = ["signal", 1, null, { corner_control: "signal", no_turn_on_red: true, terms: { model: "signal", score: 2.493, pts: [
  ["base", 0.5997, null], ["lanes", 1.3887, 4], ["turns", 0.011, 8], ["traffic", 0.2742, [1375, 24.6, 86]],
  ["wait", 0.1201, 20], ["older", 0.0991, [0.218, 58, 32, 0.241]]] } }];
let html = ctx.gradeTerms(sig, ["", "", 4, 1375, 25]);
let rows = rowsOf(html);
assert.deepEqual(rows.map((q) => q[0]), ["Base", "Lanes", "Turning cars", "Traffic", "Signal wait", "Older residents"], "a row per HCM input, short labels (Bryan, 2026-12-09: \"Just keep minimum to be clear and no explanatory text\")");
assert.deepEqual(rows.map((q) => q[2]), ["0.60", "+1.39", "+0.01", "+0.27", "+0.12", "+0.10"], "each row's points");
assert.equal(rows[1][1], "4");
assert.equal(rows[3][1], "23/min, 25 mph");
// the seniors' row: the width crossed, the time to cross it, and the 65+ share that can't finish (screenshot check,
// 2026-12-09: with terms, reasons() never reached its own walk-time line, so the share shows here or nowhere)
// and the 65+ share of residents within a quarter mile that weights it (Bryan, 2026-12-09, thread mn6yfqexku0i: "Can we
// use senior share within some radius as the most likely walkers")
assert.equal(rows[5][1], "58 ft in 32 s; 24 in 100 residents nearby are 65+, about 22 in 100 of them can't finish",
  "the seniors' row: width, time, the local 65+ share of residents and the share of them who can't finish");
assert.ok(!/%/.test(rows[5][1]), "no % on the walking panel");
// where nobody lives within the radius, SF's share stands in and the row says citywide
const cityOlder = JSON.parse(JSON.stringify(sig));
cityOlder[3].terms.pts[5][2] = [0.218, 58, 32, 0.163, "citywide"];
assert.equal(rowsOf(ctx.gradeTerms(cityOlder, ["", "", 4, 1375, 25]))[5][1],
  "58 ft in 32 s; 16 in 100 residents citywide are 65+, about 22 in 100 of them can't finish");
assert.ok(!/Estimated/.test(html), "no \"Estimated\" in the panel (Bryan, 2026-12-09: titles only)");
assert.ok(rows.slice(0, 5).every((q) => q[1].length <= 16), "no other row carries explanatory text");
assert.match(html, /<span class='tot'>Score<\/span><span class='pv tot'>Grade B: 2\.00 to 2\.75<\/span><span class='pt tot'>2\.49<\/span>/, "the score and its band");
assert.ok(!/AM peak traffic/.test(html), "no time-of-day caption at the default period");

// an uncontrolled crossing: Columbus Ave crossed at Grant Ave, Jensen 2012, on his utility (higher is calmer):
// 0.4583 base, 895 an hour of traffic at -5.1583 a vehicle a second, a crosswalk marked on 47% of its legs
const jen = ["none", 2, 576.8, { corner_control: "uncontrolled", marked: 0.465, terms: { model: "crossing", score: -0.455, vol_src: "figure", pts: [
  ["base", 0.4583, null], ["traffic", -1.2824, 895], ["marked", 0.368, 0.465]] } }];
html = ctx.gradeTerms(jen, ["", "", 4, 895, 20]);
rows = rowsOf(html);
assert.deepEqual(rows.map((q) => q[0]), ["Base", "Traffic", "Marked crosswalk"], "a row per Jensen input");
assert.deepEqual(rows.map((q) => q[2]), ["0.46", "−1.28", "+0.37"], "each row's points, traffic taking some off, a marked crosswalk adding");
assert.equal(rows[2][1], "47%");
assert.match(html, /Grade C: −0\.95 to 0\.24<\/span><span class='pt tot'>−0\.46</, "Jensen's band, higher calmer");
// Jensen's ends: A is open above, F below
assert.match(ctx.gradeTerms(["none", 0, null, { terms: { model: "crossing", score: 2.1, pts: [] } }], []), /Grade A: 1\.90 and up</);
assert.match(ctx.gradeTerms(["none", 5, null, { terms: { model: "crossing", score: -4, pts: [] } }], []), /Grade F: under −3\.43</);

// another time of day: the points say which period they are for
ctx.tod = "pm";
assert.match(ctx.gradeTerms(jen, ["", "", 4, 895, 20]), /weekday AM peak traffic/);
// a cell without terms prints nothing
assert.equal(ctx.gradeTerms(["stop", null, null, 0], []), "");

console.log("comfort-walk-terms-test: all passed");
