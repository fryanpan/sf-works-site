#!/usr/bin/env node
// The comfort map's walking grades: all crossings on the HCM bands (tools/travel/comfort-map.html, lib/walk_comfort.py,
// ONE SCALE FOR EVERY CROSSING). Bryan, 2026-12-09: "We want values comparable across control types". Checks that the
// page has no grade-set switch and no ?wgrade key; that meta.json carries the HCM 2010 cutoffs and no other model; that
// the published data holds one grade per corner; and that every graded crossing, at a signal, an all-way stop, a side
// stop or with no control, takes the HCM 2010 band of its HCM score, with the wait for a gap where there's no signal
// or all-way stop, and the seniors' points only at a signal.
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
assert.ok(/At a signal it's the wait for the walk light, and the crossing also takes points for residents 65 and over/.test(tpl), "the About says the seniors' points apply at every signal");
assert.ok(!/older walkers can't finish before/.test(tpl), "the panel's walk-time line reads as an estimate");
// Bryan, 2026-12-09: "Estimated" in titles only, so no panel string says it (the About and the page's title may)
assert.ok(!/"Estimated /.test(tpl), "no panel line says Estimated");
assert.ok(!/isn't comparable across control types/.test(tpl) && !/Jensen/.test(tpl.slice(tpl.indexOf("<h2>Intersections</h2>"), tpl.indexOf("<h2>Layers</h2>", tpl.indexOf("<h2>Intersections</h2>")))),
  "the About's Intersections section names one scale, no Jensen grade");
assert.ok(/on one scale whatever the crossing's control/.test(tpl), "the About says every crossing is on one scale");
assert.ok(/average wait for a gap in traffic/.test(tpl) && /nchrp_rpt_562\.pdf/.test(tpl), "the About gives the gap wait and its source");
assert.ok(/That wait, averaged with older walkers' longer one \(below\), also gets its own grade on the manual's scale for walkers at a two-way stop/.test(tpl) && /application-and-technical-guidelines-for-pedestrian-crossing-facilities\.pdf/.test(tpl) &&
  /the crossing takes the worse of that grade and its score's/.test(tpl), "the About gives the wait grade, its bands' source and the worse-of rule");
assert.ok(/a grade near a band's edge rests on an estimated traffic volume/.test(tpl), "the About says where a grade rests on an estimate");
assert.ok(/a share of residents/.test(tpl), "the About labels the 65+ share as residents");
console.log("ok   the walking map has no grade-set switch");

// ---- meta.json: each model's own cutoffs ----
const meta = read("meta.json");
const wg = meta.walk_grades;
assert.ok(!("sets" in wg) && !("cuts" in wg) && !("score_cuts" in wg), "no converted grade set in meta.json");
assert.deepEqual(wg.models.signal.cuts, [2, 2.75, 3.5, 4.25, 5], "HCM 2010's own cutoffs");
assert.deepEqual(Object.keys(wg.models), ["signal"], "no other grading model (Jensen 2012 grades nothing)");
assert.ok(!("corners_walk_by_grade_recal" in meta.counts), "one set of corner counts");
console.log("ok   meta.json carries the HCM 2010 cutoffs only");

// ---- the data: one grade per corner, and each crossing's grade is the HCM band of its score ----
const corners = read("corners.json");
assert.ok(!("walk_r" in corners), "corners.json holds one grade per corner");
for (const f of fs.readdirSync(path.join(DIR, "periods"))) assert.ok(!("cwr" in read("periods", f)), `${f}: one grade per corner`);
const hcm = (s) => { let g = 0; while (g < 5 && s > wg.models.signal.cuts[g] + 1e-9) g++; return g; };
const near = (s, cuts) => Math.min(...cuts.map((c) => Math.abs(c - s))) < 0.002;   // terms are rounded to 3 places
const n = {}, nA = {}, nW = {};
let nWait = 0;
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
  fnSource("olderShare") + "\n" + fnSource("gapWait") + "\n" + fnSource("olderWait") + "\n" + fnSource("gradeTerms") + "\nreturn gradeTerms;")(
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
      assert.equal(terms.model, "signal", `corner ${node}: graded on the HCM (control ${f.corner_control})`);
      if (!near(terms.score, wg.models.signal.cuts)) {
        // a street's one grade is its worst read (walk_comfort.py ONE SCORE PER STREET), whose terms ride along
        // or, waiting for a gap, the worse of that band and the wait's own grade (Bryan, 2026-12-09, "Add HCM wait grade")
        // or, at a stop sign with no marked crosswalk, up to one letter worse (lib/walk_comfort.py, NO MARKED CROSSWALK AT A STOP SIGN)
        const drop = terms.no_crosswalk ? x[1] - terms.score_grade : 0;
        assert.ok(drop === 0 || drop === 1, `corner ${node}: no marked crosswalk lowers the grade one letter at most`);
        assert.equal(x[1] - drop, Math.max(hcm(terms.score), terms.wait_grade == null ? 0 : terms.wait_grade),
          `corner ${node}: a ${f.corner_control} crossing's grade is the HCM band of ${terms.score}${terms.wait_grade == null ? "" : " or its wait's grade"}`);
      }
      const keys = terms.pts.map((q) => q[0]);
      // only a street whose cars don't stop has a wait for a gap, and is graded on it too: an uncontrolled crossing and
      // a flashing beacon's. Crossing the stopped street of a two-way stop ("side_stop")
      // has no wait, as at an all-way stop (Fable review of 2026-12-09)
      const gapCtl = f.corner_control === "uncontrolled" || f.corner_control === "beacon";
      assert.equal(terms.wait_grade != null, gapCtl, `corner ${node}: only a crossing that waits for a gap has a wait grade (${f.corner_control})`);
      if (terms.wait_grade != null) { nW[f.corner_control] = (nW[f.corner_control] || 0) + 1; if (terms.wait_grade > hcm(terms.score)) nWait++; }
      assert.ok(keys.includes(gapCtl ? "gap" : "wait"), `corner ${node}: a ${f.corner_control} crossing's delay is ${gapCtl ? "the wait for a gap" : "the signal or stop wait"}`);
      if (f.corner_control === "side_stop" || f.corner_control === "all_way") {
        assert.equal(terms.pts.find((q) => q[0] === "wait")[1], 0, `corner ${node}: no wait where the crossed street's cars stop`);
      }
      // a wait never scores calmer than no wait (Fable review, 2026-12-09: waits under a second took points off)
      const d = terms.pts.find((q) => q[0] === "gap" || q[0] === "wait");
      assert.ok(d[1] >= 0, `corner ${node}: the wait's points are never negative (${d[1]})`);
      if (f.corner_control !== "signal") {
        const o = terms.pts.find((q) => q[0] === "older");
        assert.ok(o[2][2] == null, `corner ${node}: no walk time without a walk phase`);
        // a stopped street has no wait, so no older walkers' points; a crossing that waits for a gap takes the points
        // its all-ages wait adds, 65+ residents waiting for their own longer gap (Bryan, 2026-12-14, "Add slower walkers")
        if (gapCtl) assert.ok(o[1] >= 0 && terms.wait65 >= terms.wait_all && terms.wait_all >= d[2], `corner ${node}: older walkers' wait ${terms.wait65} s >= all ages ${terms.wait_all} s >= ${d[2]} s, points ${o[1]} >= 0`);
        else assert.equal(o[1], 0, `corner ${node}: no older walkers' points where the cars stop`);
      }
      // one classification (Fable review, 2026-12-09: corner 325 showed control "none", model "crossing" and the
      // HCM's signal terms): the label, the terms and the grade come from the same read
      assert.equal(f.model, terms.model, `corner ${node}: the crossing's model label is its terms' model`);
      const ctl = strings[x[0]];
      assert.equal(ctl === "signal", f.corner_control === "signal", `corner ${node}: control ${ctl} and ${f.corner_control} agree on a signal`);
      if (f.corner_control === "signal") {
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
      n[f.corner_control] = (n[f.corner_control] || 0) + 1;
      if (x[1] === 0) nA[f.corner_control] = (nA[f.corner_control] || 0) + 1;
    }
  }
}
assert.ok(n.signal > 1000 && n.uncontrolled + n.side_stop > 1000 && n.all_way > 1000, `graded crossings by control: ${JSON.stringify(n)}`);
// comparable across controls: no control type is shut out of A (under "each model's own", uncontrolled crossings
// could never reach one), and each reaches below A somewhere
for (const c of ["signal", "all_way", "uncontrolled", "side_stop"]) {
  const a = (nA[c] || 0) / n[c];
  assert.ok(a > 0 && a < 1, `${c}: ${(100 * a).toFixed(1)}% of crossings grade A`);
}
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
// the wait grade reaches the data and sets some letters (Bryan, 2026-12-09, "Add HCM wait grade")
// a flashing beacon's crossing takes one too, now that the wait counts drivers yielding (Bryan, 2026-12-09)
assert.ok(nW.uncontrolled > 0 && nW.beacon > 0 && nWait > 0 && !nW.side_stop, `wait grades: ${JSON.stringify(nW)}, ${nWait} set the letter`);
assert.ok(n.beacon > 0, `crossings at flashing beacons: ${n.beacon}`);
console.log(`ok   ${nWait} crossings take their grade from the wait for a gap`);
console.log(`ok   every crossing on the HCM bands: ${JSON.stringify(n)}; A's ${JSON.stringify(nA)}`);
console.log("comfort-walk-own-grades-test: all passed");
