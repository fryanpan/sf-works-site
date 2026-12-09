#!/usr/bin/env node
// The comfort map's walking grades, each crossing on its own model's rule (tools/travel/comfort-map.html,
// lib/walk_comfort.py, EACH MODEL'S OWN GRADE). Bryan, 2026-12-09, choosing "Each model's own": "HCM at signals,
// Jensen's rule elsewhere, one map, no switch". Checks that the page has no grade-set switch and no ?wgrade key; that
// meta.json carries each model's own cutoffs and no converted set; that the published data holds one grade per corner;
// and that every graded crossing's grade is its own model's band of its score: a signal's the HCM 2010 band of its
// score (seniors' points included), any other crossing's the level Jensen 2012's median walker reaches, an all-way
// stop's the better of its two.
//
//   node site/tests/comfort-walk-own-grades-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const DIR = path.join(ROOT, "site", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p), "utf8"));
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");

// ---- the page: one map, no switch ----
assert.ok(!/data-s="recal"|id="wset"|Recalibrated/.test(tpl), "no HCM | Recalibrated switch in the walking key");
assert.ok(!/wgrade/.test(tpl.replace(/class="wgrade"/g, "")), "no ?wgrade key in the page's URL state");
assert.ok(!/walk_r|cwr|rowFor/.test(tpl), "the page reads one grade per corner");
assert.ok(!/common scale/.test(tpl), "the About text names no conversion between the models");
// Fable review, 2026-12-09: the seniors' step applies at every signal and its share is an estimate from assumed
// timing; the About says the two models' grades aren't comparable and where the B/C split rests on an estimate
assert.ok(!/too wide for older walkers/.test(tpl), "the About doesn't say only wide crossings lose points");
assert.ok(/Every signal crossing also takes points for residents 65 and over/.test(tpl), "the About says the seniors' points apply at every signal");
assert.ok(!/older walkers can't finish before/.test(tpl) && /"Estimated " \+/.test(tpl), "the panel's walk-time line reads as an estimate");
assert.ok(/isn't comparable across control types/.test(tpl), "the About says grades aren't comparable across control types");
assert.ok(/line between B and C rests on an estimated traffic volume/.test(tpl), "the About says where the B/C split is estimated");
assert.ok(/a share of residents/.test(tpl), "the About labels the 65+ share as residents");
console.log("ok   the walking map has no grade-set switch");

// ---- meta.json: each model's own cutoffs ----
const meta = read("meta.json");
const wg = meta.walk_grades;
assert.ok(!("sets" in wg) && !("cuts" in wg) && !("score_cuts" in wg), "no converted grade set in meta.json");
assert.deepEqual(wg.models.signal.cuts, [2, 2.75, 3.5, 4.25, 5], "HCM 2010's own cutoffs at a signal");
assert.deepEqual(wg.models.crossing.cuts, [1.8957, 0.238, -0.9503, -2.0246, -3.4307], "Jensen 2012's edges elsewhere: minus his Figure 2 intercepts");
assert.ok(!("corners_walk_by_grade_recal" in meta.counts), "one set of corner counts");
console.log("ok   meta.json carries each model's own cutoffs");

// ---- the data: one grade per corner, and each crossing's grade is its own model's band ----
const corners = read("corners.json");
assert.ok(!("walk_r" in corners), "corners.json holds one grade per corner");
for (const f of fs.readdirSync(path.join(DIR, "periods"))) assert.ok(!("cwr" in read("periods", f)), `${f}: one grade per corner`);
const hcm = (s) => { let g = 0; while (g < 5 && s > wg.models.signal.cuts[g] + 1e-9) g++; return g; };
// Jensen's rule from his split: the first level whose cumulative share, logistic(alpha_k + U), reaches 50%
const ALPHA = [-1.8957, -0.238, 0.9503, 2.0246, 3.4307];
const jensen = (u) => { const k = ALPHA.findIndex((a) => 1 / (1 + Math.exp(-(a + u))) >= 0.5); return k < 0 ? 5 : k; };
const near = (s, cuts) => Math.min(...cuts.map((c) => Math.abs(c - s))) < 0.002;   // terms are rounded to 3 places
let n = { signal: 0, crossing: 0, allway: 0 };
const strings = read("strings.json").s, nSig = [];
for (const t of read("blocks.json").tiles) {
  for (const [node, cd] of Object.entries(read("tiles", t + ".json").c)) {
    for (const r of cd.r) {
      const x = r[5];
      if (!x || x[1] == null) continue;
      const f = x[3] || {}, terms = f.terms;
      if (!terms) continue;
      const own = terms.model === "signal" ? hcm(terms.score) : jensen(terms.score);
      if (!near(terms.score, wg.models[terms.model].cuts)) {
        // a street's one grade is its worst read (walk_comfort.py ONE SCORE PER STREET), whose terms ride along
        assert.equal(x[1], own, `corner ${node}: a ${terms.model} crossing's grade is its own model's band of ${terms.score}`);
      }
      // one classification (Fable review, 2026-12-09: corner 325 showed control "none", model "crossing" and the
      // HCM's signal terms): the label, the terms and the grade come from the same read
      assert.equal(f.model, terms.model, `corner ${node}: the crossing's model label is its terms' model`);
      const ctl = strings[x[0]];
      if (terms.model === "signal") {
        assert.ok(ctl === "signal" || f.corner_control === "all_way", `corner ${node}: HCM terms only at a signal or an all-way stop (control ${ctl}, ${f.corner_control})`);
      } else {
        assert.ok(ctl !== "signal" && f.corner_control !== "signal", `corner ${node}: Jensen terms never at a signal`);
      }
      if (terms.model === "signal" && f.corner_control === "signal") {
        const older = terms.pts.find((q) => q[0] === "older");
        assert.ok(older && older[1] >= 0, `corner ${node}: a signal's seniors' points add, never take off`);
        // the time to cross is Bryan's field timing or the median of them (32 s), never SFMTA's bare minimum
        // (Fable review, 2026-12-09: on the minimum, 0.35 to 0.42 of 65+ walkers couldn't finish anywhere)
        assert.ok(older[2][2] >= 23, `corner ${node}: a signal's walk time is measured or the measured median (${older[2][2]} s)`);
        if (older[2][1] <= 50) assert.ok(older[2][0] < 0.3, `corner ${node}: under 3 in 10 can't finish a ${older[2][1]} ft street`);
        nSig.push(older[1]);
      }
      if (f.corner_control === "all_way" && f.signal_grade != null && f.jensen_grade != null && f.today_grade === x[1]) {
        assert.equal(x[1], Math.min(f.signal_grade, f.jensen_grade), `corner ${node}: an all-way stop takes the better grade`);
        n.allway++;
      }
      n[terms.model]++;
    }
  }
}
assert.ok(n.signal > 1000 && n.crossing > 1000, `graded crossings of each model: ${JSON.stringify(n)}`);
nSig.sort((a, b) => a - b);
assert.ok(nSig[Math.floor(nSig.length / 2)] < 0.15, `the median signal's seniors' points stay under a fifth of a grade (${nSig[Math.floor(nSig.length / 2)]})`);
console.log(`ok   ${n.signal} signal and ${n.crossing} other crossings graded on their own model's band (${n.allway} all-way stops on the better)`);
console.log("comfort-walk-own-grades-test: all passed");
