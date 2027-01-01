#!/usr/bin/env node
// Where a corner's walking grade comes from (tools/travel/comfort-map.html gradeTerms(), and the tiles'
// crossing cells). Bryan, 2026-12-09, on the comfort map's walking grades: "Also tool should show where the grade comes
// from and how each element in the details affect the grade". Checks that every graded crossing in the published tiles
// carries its score on the Highway Capacity Manual's scale, at every control (Bryan, 2026-12-09: "We want values
// comparable across control types"), and
// each input's points, that the points add to the score within 0.01 and the score sits in its grade's band on that
// model's cutoffs (or, where the walker waits for a gap, that the grade is the worse of the score's band and the wait's
// grade on the HCM's two-way stop bands), and that the panel prints a row per input with its points, then the score and the band.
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
// one scale for every crossing (Bryan, 2026-12-09: "We want values comparable across control types")
assert.deepEqual(Object.keys(models), ["signal"], "the HCM is the only grading model");
const band = (s, m) => {
  const md = models[m], lo = md.calmer === "lower";
  let g = 0; while (g < md.cuts.length && (lo ? s > md.cuts[g] + 0.005 : s < md.cuts[g] - 0.005)) g++; return g;
};

// the HCM's walker grade at a two-way stop by average wait, s: A up to 5, B to 10, C to 20, D to 30, E to 45, F over
const WAIT_CUTS = [5, 10, 20, 30, 45];
const waitBand = (d) => { let g = 0; while (g < 5 && d > WAIT_CUTS[g]) g++; return g; };

// ---- the data: every graded crossing carries terms that add up ----
const blocks = read("blocks.json");
let graded = 0, n = 0;
const lowered = new Set();
// the same HCM table everywhere: the signal's wait, or the wait for a gap where there's no signal or all-way stop
const INPUTS = { wait: ["base", "lanes", "turns", "traffic", "wait", "older"], gap: ["base", "lanes", "turns", "traffic", "gap", "older"] };
for (const t of blocks.tiles) {
  const tile = read("tiles", t + ".json");
  for (const [node, cd] of Object.entries(tile.c)) {
    for (const r of cd.r) {
      const x = r[5];
      if (!x || x[1] == null) continue;
      graded++;
      const f = x[3] || {}, terms = f.terms;
      assert.ok(terms, `corner ${node}: a graded crossing carries its terms`);
      assert.equal(terms.model, "signal", `corner ${node}: graded on the HCM`);
      const gapRow = terms.pts.some((q) => q[0] === "gap");
      assert.deepEqual(terms.pts.map((q) => q[0]), INPUTS[gapRow ? "gap" : "wait"], `corner ${node}: the HCM's inputs, in order`);
      // only a street whose cars don't stop waits for a gap (Fable review of 2026-12-09: the stopped
      // approach of a two-way stop took one)
      assert.equal(gapRow, f.corner_control === "uncontrolled" || f.corner_control === "beacon",
        `corner ${node}: a ${f.corner_control} crossing ${gapRow ? "waits for a gap" : "has the signal or stop wait"}`);
      // the row's traffic is the traffic its grade was read on (27 rows once showed another)
      const tr = terms.pts.find((q) => q[0] === "traffic");
      assert.equal(r[3], tr[2][0], `corner ${node}: the row's ${r[3]} an hour is the grade's ${tr[2][0]}`);
      const sum = terms.pts.reduce((a, q) => a + q[1], 0);
      assert.ok(Math.abs(sum - terms.score) <= 0.01, `corner ${node}: points add to the score (${sum.toFixed(3)} vs ${terms.score})`);
      const g = band(terms.score, terms.model), cuts = models[terms.model].cuts;
      const edge = Math.min(...cuts.map((c) => Math.abs(c - terms.score))) < 0.01 ? 1 : 0;
      // a crossing that waits for a gap also takes the HCM's grade for that wait, and grades at the worse of the two
      // (Bryan, 2026-12-09, "Add HCM wait grade"; lib/walk_comfort.py, THE WAIT GRADE)
      // a flashing beacon's too, now that the wait counts drivers yielding (Bryan, 2026-12-09)
      const waitGraded = f.corner_control === "uncontrolled" || f.corner_control === "beacon";
      // and every crossing that waits for a gap names its crosswalk marking, which sets the drivers' yield rate
      assert.equal(waitGraded, ["marked", "unmarked", "unknown", "continental", "part"].includes(f.yield_mark),
        `corner ${node}: a ${f.corner_control} crossing ${waitGraded ? "names" : "has no"} a yield marking (${f.yield_mark})`);
      assert.equal(waitGraded, terms.wait_grade != null, `corner ${node}: a ${f.corner_control} crossing ${waitGraded ? "carries" : "has no"} a wait grade`);
      if (waitGraded) {
        // the printed wait sits on its grade's side of every cutoff (48 rows once printed "45 s, grade F")
        // the graded wait is the all-ages one, 65+ residents waiting for their own longer gap (Bryan, 2026-12-14,
        // "Add slower walkers"; lib/walk_comfort.py, OLDER WALKERS): at least the 3.5 ft/s wait, at most the 65+ wait
        const dp = terms.wait_all, gen = terms.pts.find((q) => q[0] === "gap")[2];
        assert.ok(dp != null && terms.wait65 != null, `corner ${node}: a crossing that waits for a gap carries the 65+ and all-ages waits`);
        assert.ok(gen <= dp + 0.1 && dp <= terms.wait65 + 0.1, `corner ${node}: ${gen} s <= ${dp} s <= ${terms.wait65} s`);
        assert.equal(waitBand(dp), terms.wait_grade, `corner ${node}: a ${dp} s wait grades ${"ABCDEF"[terms.wait_grade]}`);
        assert.equal(x[2], dp, `corner ${node}: the cell's wait is the all-ages wait`);
        assert.ok(Math.abs(g - terms.score_grade) <= edge, `corner ${node}: score ${terms.score} sits in grade ${"ABCDEF"[terms.score_grade]}'s band`);
        assert.equal(x[1], Math.max(terms.score_grade, terms.wait_grade), `corner ${node}: the worse of the score's and the wait's grade`);
      } else if (terms.no_crosswalk) {
        // a stop sign with no marked crosswalk: the score's letter, or one worse (lib/walk_comfort.py)
        assert.ok(["all_way", "side_stop"].includes(f.corner_control), `corner ${node}: only a stop sign's crossing takes the drop (${f.corner_control})`);
        assert.ok(Math.abs(g - terms.score_grade) <= edge, `corner ${node}: score ${terms.score} sits in grade ${"ABCDEF"[terms.score_grade]}'s band`);
        assert.ok(x[1] === terms.score_grade || x[1] === terms.score_grade + 1, `corner ${node}: one letter lower at most`);
        if (x[1] > terms.score_grade) lowered.add(node);
      } else {
        assert.ok(Math.abs(g - x[1]) <= edge, `corner ${node}: score ${terms.score} sits in grade ${"ABCDEF"[x[1]]}'s band`);
      }
      n++;
    }
  }
}
assert.ok(graded > 1000, `${graded} graded crossings in the tiles`);
// stop signs with no marked crosswalk (Bryan: "Lower one letter"): the corners the photos confirmed, and no others
const photos = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "field-checks", "crosswalk-photos.json"), "utf8")).rows;
const bare = photos.filter((r) => r.answer === "not marked");
assert.deepEqual([...lowered].map(Number).sort((a, b) => a - b), [...new Set(bare.map((r) => r.corner))].sort((a, b) => a - b),
  "the published crossings graded one letter lower are the ones the photos show have no marked crosswalk");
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
const mg = tpl.match(/  function gapWait\(v\) \{[\s\S]*?\n  \}\n/);
assert.ok(mg, "the template has gapWait()");
const mw = tpl.match(/  function olderWait\(t, s, src\) \{[\s\S]*?\n  \}\n/);
assert.ok(mw, "the template has olderWait()");
vm.runInContext(mo[0] + mg[0] + mw[0] + m[0] + "\nthis.gradeTerms = gradeTerms;\nthis.gapWait = gapWait;", ctx);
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
// and the 65+ share of residents within a quarter mile that weights it (Bryan, 2026-12-09: "Can we
// use senior share within some radius as the most likely walkers")
assert.equal(rows[5][1], "58 feet in 32 s; 24 in 100 residents nearby are 65+, about 22 in 100 of them can't finish",
  "the seniors' row: width, time, the local 65+ share of residents and the share of them who can't finish");
assert.ok(!/%/.test(rows[5][1]), "no % on the walking panel");
// where nobody lives within the radius, SF's share stands in and the row says citywide
const cityOlder = JSON.parse(JSON.stringify(sig));
cityOlder[3].terms.pts[5][2] = [0.218, 58, 32, 0.163, "citywide"];
assert.equal(rowsOf(ctx.gradeTerms(cityOlder, ["", "", 4, 1375, 25]))[5][1],
  "58 feet in 32 s; 16 in 100 residents citywide are 65+, about 22 in 100 of them can't finish");
assert.ok(!/Estimated/.test(html), "no \"Estimated\" in the panel (Bryan, 2026-12-09: titles only)");
assert.ok(rows.slice(0, 5).every((q) => q[1].length <= 16), "no other row carries explanatory text");
assert.match(html, /<span class='tot'>Score<\/span><span class='pv tot'>Grade B: 2\.00 to 2\.75<\/span><span class='pt tot'>2\.49<\/span>/, "the score and its band");
assert.ok(!/AM peak traffic/.test(html), "no time-of-day caption at the default period");

// an uncontrolled crossing on the same HCM table, the wait for a gap in place of the signal wait (lib/signal_comfort.py,
// 7), and no seniors' points with no walk phase
const gap = ["none", 2, 12.3, { corner_control: "uncontrolled", terms: { model: "signal", score: 2.11, score_grade: 1, wait_grade: 2, pts: [
  ["base", 0.5997, null], ["lanes", 0.9796, 2], ["turns", 0.0569, 40], ["traffic", 0.1155, [600, 24.6, 75]],
  ["gap", 0.3583, 12.3], ["older", 0, [0, 40, null, 0.241]]] } }];
html = ctx.gradeTerms(gap, ["", "", 2, 600, 25]);
rows = rowsOf(html);
assert.deepEqual(rows.map((q) => q[0]), ["Base", "Lanes", "Turning cars", "Traffic", "Wait for a gap", "Older residents"],
  "an uncontrolled crossing shows the same HCM table, with a wait for a gap row (Bryan, 2026-12-09)");
assert.equal(rows[4][1], "12 s, grade C", "the wait for a gap carries its own grade (Bryan, 2026-12-09, \"Add HCM wait grade\")");
assert.equal(rows[5][1], "\u2013", "no walk time at an uncontrolled crossing, so no seniors' figures");
assert.match(html, /Grade B: 2\.00 to 2\.75<\/span><span class='pt tot'>2\.11</, "the score's own HCM band");
assert.match(html, /<span class='tot'>Grade<\/span><span class='pv tot'>C, set by the wait<\/span>/, "the last row says the wait set the letter");
// a quiet street: the score sets the letter
const calm = JSON.parse(JSON.stringify(gap));
calm[1] = 1; calm[3].terms.wait_grade = 0; calm[3].terms.pts[4] = ["gap", 0, 2.1];
html = ctx.gradeTerms(calm, ["", "", 2, 600, 25]);
assert.equal(rowsOf(html)[4][1], "2.1 s, grade A");
assert.match(html, /<span class='pv tot'>B, set by the score<\/span>/, "the last row says the score set the letter");
// a signal has no wait grade and no last row
assert.ok(!/set by the/.test(ctx.gradeTerms(sig, ["", "", 4, 1375, 25])), "no wait grade at a signal");
assert.equal(rowsOf(ctx.gradeTerms(["none", 0, 0.4, { corner_control: "uncontrolled", terms: { model: "signal", score: 1.6, pts: [["gap", -0.04, 0.4]] } }], []))[0][1], "0.4 s");
assert.equal(rowsOf(ctx.gradeTerms(["none", 5, 900, { corner_control: "uncontrolled", terms: { model: "signal", score: 5.6, pts: [["gap", 0.27, 900]] } }], []))[0][1], "Over 10 min");
assert.equal(rowsOf(ctx.gradeTerms(["none", 5, 900, { corner_control: "uncontrolled", terms: { model: "signal", score: 3.6, score_grade: 3, wait_grade: 5, pts: [["gap", 0.27, 900]] } }], []))[0][1], "Over 10 min, grade F");
assert.ok(!/Danish|Jensen/.test(tpl.slice(tpl.indexOf("function gradeTerms"), tpl.indexOf("function olderShare"))), "no Jensen grade in the panel");

// older walkers at a crossing with no signal (Bryan, 2026-12-14, "Add slower walkers"): the 65+ wait and the all-ages
// wait print on the Older residents row, the 65+ wait first (a flow story keeps a reason's first phrase); the gap row keeps
// the 3.5 ft/s wait
const old = JSON.parse(JSON.stringify(gap));
old[2] = 14.2; old[3].terms.wait65 = 23.6; old[3].terms.wait_all = 14.2; old[3].terms.pts[5] = ["older", 0.0058, [0, 40, null, 0.241]];
rows = rowsOf(ctx.gradeTerms(old, ["", "", 2, 600, 25]));
assert.equal(rows[4][1], "12 s", "the gap row: the wait at 3.5 ft/s; the all-ages wait sets the grade");
assert.equal(rows[5][1], "24 s; 24 in 100 residents nearby are 65+; all ages 14 s, grade C");
old[3].terms.pts[5][2] = [0, 40, null, 0.163, "citywide"];
assert.equal(rowsOf(ctx.gradeTerms(old, ["", "", 2, 600, 25]))[5][1], "24 s; 16 in 100 residents citywide are 65+; all ages 14 s, grade C");
assert.equal(rows[5][2], "+0.01", "the older residents' points");
assert.match(ctx.gradeTerms(old, ["", "", 2, 600, 25]), /<span class='pv tot'>C, set by the wait<\/span>/, "the last row names the wait's grade");

// a wait just over a cutoff prints on its grade's side: a tenth of a second within a second of a cutoff
const edge = JSON.parse(JSON.stringify(gap));
edge[1] = 5; edge[3].terms.wait_grade = 5; edge[3].terms.pts[4] = ["gap", 0.153, 45.1];
assert.equal(rowsOf(ctx.gradeTerms(edge, ["", "", 2, 600, 25]))[4][1], "45.1 s, grade F", "never \"45 s, grade F\"");
edge[3].terms.wait_grade = 4; edge[3].terms.pts[4] = ["gap", 0.153, 45];
assert.equal(rowsOf(ctx.gradeTerms(edge, ["", "", 2, 600, 25]))[4][1], "45.0 s, grade E");
for (const v of [4.96, 5.1, 9.95, 10.1, 19.5, 20.1, 29.9, 30.1, 44.6, 45.1, 45.9, 61.3, 88]) {
  const shown = parseFloat(ctx.gapWait(v));
  assert.equal(waitBand(shown), waitBand(v), `${v} s prints as ${ctx.gapWait(v)}, on the same side of every cutoff`);
}
assert.equal(ctx.gapWait(61.3), "61 s");
// a crossing without a wait grade shows its wait for a gap alone
const bcn = JSON.parse(JSON.stringify(gap));
delete bcn[3].terms.wait_grade; delete bcn[3].terms.score_grade; bcn[1] = 1;
html = ctx.gradeTerms(bcn, ["", "", 2, 600, 25]);
assert.equal(rowsOf(html)[4][1], "12 s");
assert.ok(!/set by the/.test(html), "no last row without a wait grade");

// the crosswalk row: the marking and the drivers' yield rate it sets, from US field studies (Bryan, 2026-12-09, on the
// yield-rates thread: "Study rates are fine -- for crosswalks at stop signs and signals, of course there should be
// higher rates than that"), in "in 100" since the walking panel prints no percent
const my = tpl.match(/  function yieldNote\(mark, rate, kind\) \{[\s\S]*?\n  \}\n/);
assert.ok(my, "the template has yieldNote()");
ctx.D.meta.walk_grades.yield = { marked: 0.45, continental: 0.55, unmarked: 0.1, no_record: 0.25, rrfb: 0.8 };
vm.runInContext(my[0] + "\nthis.yieldNote = yieldNote;", ctx);
assert.equal(ctx.yieldNote("marked", 0.45, "plain"), "Marked, 45 in 100 drivers yield (US studies)");
assert.equal(ctx.yieldNote("marked", 0.55, "continental"), "Continental marking, 55 in 100 drivers yield (US studies)");
assert.equal(ctx.yieldNote("marked", 0.8, "rrfb"), "Flashing beacon, 80 in 100 drivers yield (US studies)");
assert.equal(ctx.yieldNote("unmarked", 0.45, "plain"), "Not marked, 10 in 100 drivers yield (US studies)");
assert.equal(ctx.yieldNote("unknown", 0.45, "plain"), "No marking record, so we assume 25 in 100 drivers yield");
assert.match(tpl, /doesn't say whether a crossing is marked, we assume 25 in 100 yield\. That's our assumption, not a study's/, "the About calls the no-record rate ours, not a study's");
assert.equal(ctx.yieldNote("part", 0.45, "plain"), "Marked on some legs, 45 in 100 drivers yield (US studies) where marked, 10 in 100 where not");
assert.match(ctx.yieldNote("continental", 0.55, "continental"), /^Maybe marked .* 55 in 100 drivers yield \(US studies\) if so, 10 in 100 if not$/);
for (const k of ["marked", "unmarked", "unknown", "part", "continental"]) {
  assert.ok(!/%|crowded|assumed/i.test(ctx.yieldNote(k, 0.45, "plain")), `the ${k} crosswalk row has no percent, no "crowded" and no "assumed"`);
}
// the row prints before reasons() hands the inputs to the points table, so a graded crossing shows it
assert.ok(/if \(f\.yield_mark\) L\.push\(\["Crosswalk", yieldNote\(f\.yield_mark, f\.yield_rate, f\.yield_kind\)\]\);\n    if \(f\.terms\) return L;/.test(tpl),
  "reasons() prints the crosswalk row before it stops for the points table");
// the About gives the study rates, says they come from US studies, not SF counts, and only where nothing stops drivers
assert.match(tpl, /45 in 100 drivers yield at a plain marked crosswalk/);
assert.match(tpl, /55 in 100 at a continental crosswalk on a street of 30 mph or less/);
assert.match(tpl, /80 in 100 at a rapid flashing beacon/);
assert.match(tpl, /These come from US studies, not SF counts/);
assert.match(tpl, /They apply only where drivers face no signal or stop sign/);
assert.ok(!/9 in 10 drivers|our estimates, not a measured SF rate/.test(tpl), "no 90/10 estimate left on the page");
assert.ok(!/we don't grade that wait there/.test(tpl), "no About line saying beacons go ungraded");

// a stop sign with no marked crosswalk: the score's own letter, then the letter it's lowered to and why
const bareCell = ["stop", 1, null, { corner_control: "all_way", terms: { model: "signal", score: 1.65, score_grade: 0, no_crosswalk: true, pts: [["base", 1.65, null]] } }];
const bareRows = ctx.gradeTerms(bareCell, []);
assert.match(bareRows, /Grade A: up to/);
assert.match(bareRows, /B, one letter lower: no marked crosswalk/);
bareCell[1] = 0;   // a street so quiet the stop sign changes nothing: no drop, no row
assert.doesNotMatch(ctx.gradeTerms(bareCell, []), /one letter lower/);
assert.match(tpl, /f\.terms\.no_crosswalk\) L\.push\(\["Crosswalk", "Not marked"\]\)/, "the crossing's reasons say it isn't marked");
assert.ok(tpl.includes(`checked ${photos.length} of these crossings`) && tpl.includes(`${bare.length} have no marked crosswalk`), "the method's counts are the file's");

// another time of day: the points say which period they are for
ctx.tod = "pm";
assert.match(ctx.gradeTerms(gap, ["", "", 2, 600, 25]), /weekday AM peak traffic/);
// a cell without terms prints nothing
assert.equal(ctx.gradeTerms(["stop", null, null, 0], []), "");

console.log("comfort-walk-terms-test: all passed");
