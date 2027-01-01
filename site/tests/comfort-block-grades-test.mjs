#!/usr/bin/env node
// The walking map's blocks: the page's own rule and panel lines, run on every block at every time of day.
//
//   node tests/comfort-block-grades-test.mjs
//
// A block drops from an A to a B only where its sidewalk is 3 feet or more under the City plan's minimum (lib/block_grade.py,
// tools/travel/block-grades.py). A block 1 or 2 feet under keeps its grade and its panel still shows its width beside the minimum.
// Every block below an A names its main cause, and a tap opens the nearer of a block and a corner.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const DIR = path.join(ROOT, "site", "data", "comfort-map"), J = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
const W = J("sidewalks.json"), G = J("block-grades.json"), LET = ["A", "B", "C", "D", "E", "F"], N = W.f.length;
const fn = (name) => {
  const a = tpl.indexOf("  function " + name + "("); assert.ok(a >= 0, name);
  const l = tpl.slice(a).split("\n"), one = l[0].replace(/\/\/.*$/, "").trim();
  return one.endsWith("}") && one.split("{").length === one.split("}").length ? l[0] : l.slice(0, l.indexOf("  }") + 1).join("\n");
};
const NAMES = ["wkUnder", "wkGrade", "wkLeast", "blockHcm", "blockGrade", "wkCause", "walkLines"];
const page = new Function("D", "GRADES", "esc", `var tod = "am"; ${tpl.match(/ {2}var WK_WHY = .*/)[0]}\n${NAMES.map(fn).join("\n")}\nreturn { ${NAMES.join(", ")}, at: function (t) { tod = t; } };`)({ w: W, g: G, meta: J("meta.json") }, LET, String);
const from = (i) => W.from[W.f[i]];
const lines = (i) => page.walkLines(page.blockHcm(i), W.w[i], page.wkLeast(i), W.d[i] ? W.sides[W.d[i] - 1] : "", from(i), from(i) === "rebuilt" ? W.rebuilt.projects[W.rebuilt.blocks[i]] : null, W.v[i]);
const RULE = /^Main cause: narrow sidewalk, by <a href="about\/#sidewalks"/, OFF = "Width may be 2 feet off";

// the first draw runs before a time of day is picked, and takes the map's default
page.at(null);
assert.equal(LET[page.blockHcm(0)], G.hcm.am[0], "a grade before a time of day is set");

// the rule
assert.equal(G.under_ft, 3);
assert.deepEqual([13, 12, 11, 10, 9, 8, 0].map((w) => page.wkGrade(0, w, 12)), [0, 0, 0, 0, 1, 1, 1], "2 feet under keeps its A, 3 drops to B");
assert.deepEqual([1, 2, 3, 4, 5].map((h) => page.wkGrade(h, 0, 12)), [1, 2, 3, 4, 5], "no other letter moves");
assert.equal(page.wkGrade(0, null, 12), 0, "a width we don't know leaves the A");
assert.equal(page.wkGrade(0, 3, 0), 0, "no minimum, nothing to be under");

const causes = new Set();
// every block, every time of day: the page lowers the blocks the data step counted, and says so on exactly those
for (const t of Object.keys(G.hcm)) {
  page.at(t);
  let low = 0, short = 0;
  for (let i = 0; i < N; i++) {
    if (W.f[i] < 0) { assert.equal(G.hcm[t][i], "-"); continue; }
    const h = page.blockHcm(i), g = page.blockGrade(i), u = page.wkUnder(W.w[i], page.wkLeast(i)), l = lines(i), on = h === 0 && u >= 3, why = page.wkCause(i);
    assert.equal(g, on ? 1 : h);
    low += on;
    // the cause: our rule where it set the letter, else the data step's (test_block_grades.py checks it against the score), and none on an A
    assert.equal(why != null, g !== 0, `${t} ${i}: a block below an A names a cause, and an A none`);
    assert.equal(RULE.test(why || ""), on, `${t} ${i}: our rule is the cause exactly where it set the letter`);
    if (h > 0) { causes.add(G.cause[t][i]); assert.equal(why.replace("likely ", ""), "Main cause: " + G.causes[G.cause[t][i]]); if (/narrow sidewalk$/.test(why)) assert.equal(/likely/.test(why), W.w[i] == null); }
    assert.equal(l.includes(OFF), on, `${t} ${i}: the width's error shows only where it could have set the letter`);
    assert.ok(!l.some((x) => /under the City|close call/i.test(x)), "the shortfall is said once, by the width beside the minimum");
    if (u === 1 || u === 2) { short++; assert.equal(g, h, "1 or 2 feet under keeps its grade"); }
    if (W.w[i] == null) { assert.match(l[0], /^Sidewalk width not known, /); }
    if (h == null) assert.equal(why, "Closed to cars, so no grade");
  }
  assert.equal(low, G.counts[t].lowered, `${t}: the page and tools/travel/block-grades.py lower the same number`);
  assert.ok(short > 500, `${t}: ${short} blocks are 1 or 2 feet under`);
}

assert.ok(causes.has("H") && causes.has("W") && causes.has("S"), `causes in use: ${[...causes]}`);

// the panel's words
page.at("am");
assert.deepEqual(page.walkLines(0, 7, 12, "", "both", null, 0).map((x) => x.replace(/<[^>]+>/g, "")), ["Sidewalk 7 feet, City minimum 12 feet", OFF]);
assert.deepEqual(page.walkLines(0, 10, 12, "", "both", null, 0), ["Sidewalk 10 feet, City minimum 12 feet"]);
assert.deepEqual(page.walkLines(0, 11, 12, "north", "side", null, 0), ["North side sidewalk 11 feet, City minimum 12 feet"]);
assert.deepEqual(page.walkLines(2, 7, 12, "", "both", null, 0), ["Sidewalk 7 feet, City minimum 12 feet"]);
assert.ok(page.walkLines(0, null, 12, "", "disagree", null, 0).includes("Not checked against the minimum"));
assert.ok(!/%/.test(fn("walkLines") + fn("walkPanel")), "walking never shows a percent");

// Grant Avenue, the About page's example: a 7 foot sidewalk the manual alone gives an A
const B = J("blocks.json"), grant = B.names.indexOf("GRANT AVE");
assert.ok(B.nm.some((n, i) => n === grant && W.w[i] === 7 && page.blockHcm(i) === 0 && page.blockGrade(i) === 1), "Grant Avenue has a 7 foot sidewalk that loses its A");

// a tap: two corners 30 pixels apart with a block between them, dots of 11 pixels at zoom 16
{
  const src = ["nearer", "ptSeg", "lineDist"].map(fn).join("\n"), R = tpl.match(/ {2}var CORNER_R = \{[\s\S]*?\};/)[0];
  const feats = [["corners", { k: 0 }], ["corners", { k: 1 }], ["walk", { i: 0 }]].map(([id, properties]) => ({ layer: { id }, properties }));
  const tap = (zoom, list = feats) => { const f = new Function("map", "D", "styleVals", `${R}\n${src}\nreturn nearer;`)({ getZoom: () => zoom, project: (c) => ({ x: c[0], y: c[1] }), queryRenderedFeatures: () => list }, { cp: [[0, 0], [30, 0]], runs: [[[0, 0], [30, 0]]] }, () => ({ cs: 1.3 })); return (x, y) => { const h = f({ x, y }); return h && h.kind + (h.k ?? h.i); }; };
  assert.equal(tap(16)(15, 0), "block0", "the middle of a short block opens the block");
  assert.equal(tap(16)(14, 5), "block0", "and so does a tap just beside it");
  assert.equal(tap(16)(2, 2), "corner0", "a tap on a dot opens the corner, though the line runs under it");
  assert.equal(tap(16)(29, -3), "corner1");
  assert.equal(tap(16)(-13, 0), "corner0", "past the end of the block, the dot is nearer");
  assert.equal(tap(11)(3, 0), "corner0", "a city zoom's speck still takes a tap within 4 pixels");
  assert.equal(tap(11)(15, 0), "block0");
  assert.equal(tap(16, [])(15, 0), null);
}

// the legend and the drawing
assert.match(tpl, /id="leg-ng"[^\n]*No grade<\/li>/, "the legend names the grey of no grade");
assert.match(tpl, /g == null \? "" : timeSection\("b", i\)/, "no cars chart on a block closed to cars");
assert.ok(!/\d ft\b|" ft\b/.test(tpl.replace(/^\s*\/\/.*$/gm, "").replace(/\/\/ .*$/gm, "")), "the page says feet, never ft");
assert.match(tpl, /id="leg-uk"[^\n]*Sidewalk width not known<\/li>/, "the legend names the dashes");
assert.match(tpl, /map\.setFilter\("walk-gap", \["all", \[">=", \["get", "s"\], 0\], \["==", \["get", "uk"\], 1\]\]/, "only a graded block with no known width is dashed");
const lum = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const edge = tpl.match(/"walk-case", "line-color", "(#\w{6})"/)[1];
assert.ok((lum("#f4f4f4") + 0.05) / (lum(edge) + 0.05) >= 3, "the edge round B and worse stands out at least 3 to 1 on the land");

// the About page
const about = await import("../src/pages/transportation-comfort-map-about.mjs"), text = (await about.render()).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
assert.ok(!/__[A-Z_]+__/.test(text), "every figure is filled in");
assert.match(text, /A block whose sidewalk is 3 feet or more under the City plan's minimum width can't get an A, so it gets a B\. That rule is ours and not from a study\./);
assert.match(text, /The 3-foot cutoff is our choice too\. Our widths can be off by about 2 feet/);
assert.ok(!/\d ft\b/.test(text), "About says feet, never ft");
assert.match(text, /Tapping a block below an A names the main cause\./);
assert.match(text, /We measured it on December 27, 2026/, "the curb to curb widths carry their date");
const am = G.counts.am, all = am.hcm.reduce((a, v) => a + v, 0), pct = (v) => Math.round((100 * v) / all) + "%";
assert.ok(text.includes(`it gives an A to ${pct(am.hcm[0])} of SF's blocks in the weekday AM peak`) && text.includes(`With the rule it's ${pct(am.hcm[0] - am.lowered)}.`));
console.log(`comfort-block-grades-test: ok (${Object.entries(G.counts).map(([t, c]) => t + " " + c.lowered).join(", ")} lowered)`);
