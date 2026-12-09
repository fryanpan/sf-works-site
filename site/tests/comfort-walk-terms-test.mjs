#!/usr/bin/env node
// Where a corner's walking grade comes from (tools/travel/comfort-map.html gradeTerms(), and the tiles'
// crossing cells). Bryan, 2026-12-09, on the comfort map's walking grades: "Also tool should show where the grade comes
// from and how each element in the details affect the grade". Checks that every graded crossing in the published tiles
// carries its score on the Highway Capacity Manual's scale and each input's points, that the points add to the score
// within 0.01 and the score sits in its grade's band, and that the panel prints a row per input with its points, then
// the score and the band.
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
const cuts = meta.walk_grades && meta.walk_grades.score_cuts;
assert.deepEqual(cuts, [2, 2.75, 3.5, 4.25, 5], "meta.json carries the HCM 2010 grade bands the scores sit in");
const band = (s) => { let g = 0; while (g < cuts.length && s > cuts[g] + 0.005) g++; return g; };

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
      const g = band(terms.score);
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
  GRADES: ["A", "B", "C", "D", "E", "F"], D: { meta: { walk_grades: { score_cuts: cuts }, periods: [{ id: "am", label: "weekday AM peak, 7 to 9" }], period_default: "am" } },
  tod: "am",
  esc: (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
  fmt: (v) => Number(v).toLocaleString("en-US"),
  perMin: (vph) => { const mm = vph / 60; return mm < 10 ? String(Math.round(mm * 10) / 10) : String(Math.round(mm)); },
};
vm.createContext(ctx);
vm.runInContext(m[0] + "\nthis.gradeTerms = gradeTerms;", ctx);
const rowsOf = (html) => [...html.matchAll(/<span>([^<]*)<\/span><span class='pv'>([^<]*)<\/span><span class='pt'>([^<]*)<\/span>/g)].map((q) => q.slice(1));

// a signal crossing: Broadway crossed at Stockton St, as lib/walk_comfort.py scores it
const sig = ["signal", 1, null, { corner_control: "signal", no_turn_on_red: true, terms: { model: "signal", score: 2.493, pts: [
  ["base", 0.5997, null], ["lanes", 1.3887, 4], ["turns", 0.011, 8], ["traffic", 0.2742, [1375, 24.6, 86]],
  ["wait", 0.1201, 20], ["older", 0.0991, [0.335, 58]]] } }];
let html = ctx.gradeTerms(sig, ["", "", 4, 1375, 25]);
let rows = rowsOf(html);
assert.deepEqual(rows.map((q) => q[0]), ["Starting point", "Lanes to cross", "Turning cars", "Traffic and speed", "Wait for the walk signal", "Time for older walkers"], "a row per HCM input");
assert.deepEqual(rows.map((q) => q[2]), ["0.60", "+1.39", "+0.01", "+0.27", "+0.12", "+0.10"], "each row's points");
assert.equal(rows[1][1], "4 lanes");
assert.match(rows[3][1], /^23 cars a minute, faster drivers at 25 mph$/);
assert.match(rows[5][1], /^58 ft; about 3 in 10 walkers 65 and over/);
assert.match(html, /<span class='tot'>Score<\/span><span class='pv tot'>Grade B: 2\.00 to 2\.75<\/span><span class='pt tot'>2\.49<\/span>/, "the score and its band");
assert.ok(!/Points for/.test(html), "no time-of-day caption at the default period");

// an uncontrolled crossing: Columbus Ave crossed at Grant Ave, Jensen 2012
const jen = ["none", 1, 576.8, { corner_control: "uncontrolled", marked: 0.465, terms: { model: "crossing", score: 2.313, vol_src: "figure", pts: [
  ["base", 1.6129, null], ["traffic", 0.9767, 895], ["marked", -0.2763, 0.465]] } }];
html = ctx.gradeTerms(jen, ["", "", 4, 895, 20]);
rows = rowsOf(html);
assert.deepEqual(rows.map((q) => q[0]), ["Starting point", "Traffic", "Marked crosswalk", "Lanes and speed"], "a row per Jensen input, and the inputs his model leaves out");
assert.deepEqual(rows.map((q) => q[2]), ["1.61", "+0.98", "−0.28", "0.00"], "each row's points, a marked crosswalk taking some off");
assert.equal(rows[2][1], "On some legs (about 47% chance here)");
assert.match(html, /Grade B: 2\.00 to 2\.75<\/span><span class='pt tot'>2\.31</);

// another time of day: the points say which period they are for
ctx.tod = "pm";
assert.match(ctx.gradeTerms(jen, ["", "", 4, 895, 20]), /Points for weekday AM peak traffic/);
// a cell without terms prints nothing
assert.equal(ctx.gradeTerms(["stop", null, null, 0], []), "");

console.log("comfort-walk-terms-test: all passed");
