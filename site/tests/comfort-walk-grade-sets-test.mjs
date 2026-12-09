#!/usr/bin/env node
// The comfort map's two walking grade sets (tools/travel/comfort-map.html, lib/walk_comfort.py GRADE_SETS). Bryan,
// 2026-12-09, on the walking corner grades: "Name this option HCM and then make another map of recalibrated scores".
// Checks that the walking key carries a two-option switch, "HCM | Recalibrated"; that ?wgrade=recal round-trips
// through the page's URL state; that the corner panel bands a crossing's score on the active set's cutoffs and reads
// the recalibrated row figures on that set; and that the published data carries both sets for every corner.
//
//   node site/tests/comfort-walk-grade-sets-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const DIR = path.join(ROOT, "site", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p), "utf8"));
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
const fn = (name) => {
  const m = tpl.match(new RegExp("  function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}"));
  assert.ok(m, `the template has ${name}()`);
  return m[0];
};

// ---- the switch: two options in the walking key ----
const key = tpl.match(/<div id="wscale"[\s\S]*?<\/ul><\/div>/);
assert.ok(key, "the walking key");
const opts = [...key[0].matchAll(/<button type="button" data-s="(\w+)" aria-pressed="(true|false)">([^<]+)<\/button>/g)].map((q) => [q[1], q[3]]);
assert.deepEqual(opts, [["hcm", "HCM"], ["recal", "Recalibrated"]], "a two-option switch, HCM | Recalibrated");
assert.match(key[0], /class="seg wset"[^>]*role="group"/, "the switch is one labelled group");
console.log("ok   the walking key carries the HCM | Recalibrated switch");

// ---- the URL: ?wgrade=recal round-trips ----
const ctx = {
  GRADES: ["A", "B", "C", "D", "E", "F"], CTX_ALIAS: {}, D: { meta: { period_default: "am" }, runs: [], cp: [] },
  document: { getElementById: () => null }, areaKey: (x) => x, URLSearchParams,
};
vm.createContext(ctx);
vm.runInContext(fn("queryFromState") + "\n" + fn("stateFromQuery") + "\nthis.q = queryFromState; this.s = stateFromQuery;", ctx);
const url = ctx.q({ mode: "walk", wgrade: "recal" }).toString();
assert.equal(url, "mode=walk&wgrade=recal");
assert.equal(ctx.s(new URLSearchParams(url)).wgrade, "recal", "wgrade=recal reads back");
assert.equal(ctx.s(new URLSearchParams("mode=walk")).wgrade, undefined, "HCM is the default, with no key");
assert.equal(ctx.s(new URLSearchParams("mode=walk&wgrade=nonsense")).wgrade, undefined, "an unknown set falls back to HCM");
assert.equal(ctx.q({ mode: "walk" }).toString(), "mode=walk", "the HCM view writes no key");
assert.ok(/var OWN = \[[^\]]*"wgrade"/.test(tpl), "the page owns wgrade, so leaving the recalibrated view clears it");
assert.ok(/var ws = st\.wgrade === "recal" \? "recal" : "hcm";\s*if \(ws !== wset\) setWset\(ws\);/.test(tpl), "setViewState applies the set");
console.log("ok   ?wgrade=recal round-trips through the URL state");

// ---- the panel: the active set's band and row figures ----
const meta = read("meta.json");
const sets = meta.walk_grades && meta.walk_grades.sets;
assert.ok(sets && sets.hcm && sets.recal, "meta.json carries both grade sets");
assert.equal(sets.hcm.label, "HCM");
assert.equal(sets.recal.label, "Recalibrated");
assert.deepEqual(sets.hcm.score_cuts, [2, 2.75, 3.5, 4.25, 5]);
assert.deepEqual(sets.recal.score_cuts, [0.54, 1.78, 2.67, 3.48, 4.54]);
const pctx = {
  GRADES: ["A", "B", "C", "D", "E", "F"], wset: "hcm",
  D: { meta: { walk_grades: meta.walk_grades, periods: [{ id: "am", label: "weekday AM peak, 7 to 9" }], period_default: "am" } },
  tod: "am",
  esc: (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
  fmt: (v) => Number(v).toLocaleString("en-US"),
  perMin: (vph) => { const mm = vph / 60; return mm < 10 ? String(Math.round(mm * 10) / 10) : String(Math.round(mm)); },
};
vm.createContext(pctx);
vm.runInContext(fn("gradeTerms") + "\n" + fn("rowFor") + "\nthis.gradeTerms = gradeTerms; this.rowFor = rowFor;", pctx);
// Broadway crossed at Stockton St, a signal scoring 2.49: B on the HCM's cutoffs, C on the recalibrated ones
const terms = { model: "signal", score: 2.493, pts: [["base", 0.5997, null], ["lanes", 1.3887, 4], ["turns", 0.011, 8],
  ["traffic", 0.2742, [1375, 24.6, 86]], ["wait", 0.1201, 20], ["older", 0.0991, [0.335, 58]]] };
const row = ["", "", 4, 1375, 25, ["signal", 1, null, { corner_control: "signal", terms }], 2, 1, 0, { g: 2, t: [2, 2] }];
let r = pctx.rowFor(row);
assert.equal(r, row, "on HCM the row is as published");
assert.match(pctx.gradeTerms(r[5], r), /Grade B: 2\.00 to 2\.75<\/span><span class='pt tot'>2\.49</, "HCM band");
pctx.wset = "recal";
r = pctx.rowFor(row);
assert.equal(r[5][1], 2, "the crossing's recalibrated grade");
assert.deepEqual([r[6], r[7]], [2, 2], "the trip's recalibrated grade");
assert.match(pctx.gradeTerms(r[5], r), /Grade C: 1\.78 to 2\.67<\/span><span class='pt tot'>2\.49</, "the recalibrated band");
assert.equal(row[5][1], 1, "the published row is left as it was");
// an all-way stop's two grades, and terms from another read of the street, come from the recalibrated figures
const t2 = Object.assign({}, terms, { score: 3.1 });
const aw = ["", "", 2, 300, 25, ["stop", 1, null, { corner_control: "all_way", signal_grade: 1, jensen_grade: 2, terms }], 1, 1, 0,
  { g: 3, t: [1, 3], sg: 3, jg: 3, terms: t2 }];
r = pctx.rowFor(aw);
assert.deepEqual([r[5][3].signal_grade, r[5][3].jensen_grade, r[5][3].terms.score], [3, 3, 3.1]);
assert.match(pctx.gradeTerms(r[5], r), /Grade D: 2\.67 to 3\.48<\/span><span class='pt tot'>3\.10</);
assert.ok(/var rows = cd\.r\.map\(rowFor\);/.test(tpl) && /cd\.r\.map\(rowFor\)\.forEach/.test(tpl), "the panel and the map's bars read rows through rowFor()");
console.log("ok   the corner panel bands scores on the active set");

// ---- the data: both sets for every corner, in every period ----
const corners = read("corners.json");
assert.equal(corners.walk_r.length, corners.walk.length, "a recalibrated grade per corner");
assert.ok(corners.walk.every((g, k) => (g == null) === (corners.walk_r[k] == null)), "graded on one set iff on the other");
for (const f of fs.readdirSync(path.join(DIR, "periods"))) {
  const ps = read("periods", f);
  assert.equal(ps.cwr.length, ps.cw.length, `${f}: a recalibrated grade per corner`);
}
const blocks = read("blocks.json");
let rows = 0;
for (const t of blocks.tiles) {
  const tile = read("tiles", t + ".json");
  for (const cd of Object.values(tile.c)) for (const q of cd.r) {
    assert.ok(q[9] && "g" in q[9] && Array.isArray(q[9].t), "every panel row carries its recalibrated figures");
    assert.equal(q[9].g == null, q[5] == null || q[5][1] == null, "a crossing graded on one set is graded on the other");
    rows++;
  }
}
console.log(`ok   ${rows} panel rows carry recalibrated figures`);
console.log("comfort-walk-grade-sets-test: all passed");
