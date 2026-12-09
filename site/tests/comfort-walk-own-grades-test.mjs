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
assert.ok(!/older walkers can't finish before/.test(tpl), "the panel's walk-time line reads as an estimate");
// Bryan, 2026-12-09: "Estimated" in titles only, so no panel string says it (the About and the page's title may)
assert.ok(!/"Estimated /.test(tpl), "no panel line says Estimated");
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
// the page's own gradeTerms() and olderShare(), lifted from the template and run on stubs of what they read
const fnSource = (name) => {
  const at = tpl.indexOf("function " + name + "(");
  assert.ok(at >= 0, `the template has ${name}()`);
  let d = 0, i = tpl.indexOf("{", at);
  for (let j = i; j < tpl.length; j++) { if (tpl[j] === "{") d++; else if (tpl[j] === "}" && --d === 0) return tpl.slice(at, j + 1); }
  throw new Error(name + "(): no closing brace");
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const gradeTerms = new Function("D", "GRADES", "esc", "fmt", "perMin", "tod",
  fnSource("olderShare") + "\n" + fnSource("gradeTerms") + "\nreturn gradeTerms;")(
  { meta: meta }, ["A", "B", "C", "D", "E", "F"], esc, (v) => v == null ? "" : Number(v).toLocaleString("en-US"), (v) => String(v), undefined);
const seen = [];
let nShare = 0, nCity = 0;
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
        // the 65+ share of residents within a quarter mile weights the points (Bryan, 2026-12-09), or SF's 0.163
        // marked "citywide" where nobody lives that close
        assert.ok(typeof older[2][3] === "number" && older[2][3] >= 0 && older[2][3] <= 1, `corner ${node}: a signal carries its local 65+ share`);
        if (older[2][4] === "citywide") { nCity++; assert.equal(older[2][3], 0.163, `corner ${node}: the citywide share stands in`); }
        if (older[2][0] > 0) { nShare++; seen.push([node, gradeTerms(x, r), older[2]]); }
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
// The 65+ share is reachable in the rendered panel, not only present in the template (screenshot check, 2026-12-09:
// reasons() returns before its walk-time line whenever a crossing has terms, which 3,094 of 3,098 signal crossings
// do). Each such crossing's points table, rendered by the page's own gradeTerms(), carries the share on its Older
// residents row. comfort-walk-panel-browser-test.mjs checks the same in a browser.
assert.equal(seen.length, nShare, "every signal crossing with a 65+ share rendered");
for (const [node, html, o] of seen) {
  const want = Math.round(o[3] * 100) + " in 100 residents " + (o[4] === "citywide" ? "citywide" : "nearby") + " are 65+, about " +
    Math.max(1, Math.round(o[0] * 100)) + " in 100 of them can&#39;t finish";
  assert.ok(html.replace(/'/g, "&#39;").includes(want), `corner ${node}: the Older residents row says "${want}"`);
  assert.ok(!/Estimated/.test(html), `corner ${node}: no "Estimated" in the panel`);
}
assert.ok(nShare > 1000, `signal crossings whose panel gives a 65+ share: ${nShare}`);
assert.ok(nCity < nSig.length / 4, `most signal crossings take a local 65+ share (${nCity} of ${nSig.length} citywide)`);
console.log(`ok   ${nShare} signal crossings show their 65+ share on the Older residents row; ${nCity} of ${nSig.length} take the citywide share`);
nSig.sort((a, b) => a - b);
assert.ok(nSig[Math.floor(nSig.length / 2)] < 0.15, `the median signal's seniors' points stay under a fifth of a grade (${nSig[Math.floor(nSig.length / 2)]})`);
console.log(`ok   ${n.signal} signal and ${n.crossing} other crossings graded on their own model's band (${n.allway} all-way stops on the better)`);
console.log("comfort-walk-own-grades-test: all passed");
