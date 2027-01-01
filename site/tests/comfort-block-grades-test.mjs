#!/usr/bin/env node
// The walking map's blocks: the page's own rule and panel lines, run on every block at every time of day.
//
//   node tests/comfort-block-grades-test.mjs
//
// A block drops from an A to a B only where its sidewalk is 3 feet or more under the City plan's minimum (lib/block_grade.py,
// tools/travel/block-grades.py). A block 1 or 2 feet under keeps its grade and its panel still says how far under it is.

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
const NAMES = ["wkUnder", "wkGrade", "wkLeast", "blockHcm", "blockGrade", "walkLines"];
const page = new Function("D", "GRADES", "esc", `var tod = "am"; ${tpl.match(/ {2}var WK_WHY = .*/)[0]}\n${NAMES.map(fn).join("\n")}\nreturn { ${NAMES.join(", ")}, at: function (t) { tod = t; } };`)({ w: W, g: G, meta: J("meta.json") }, LET, String);
const from = (i) => W.from[W.f[i]];
const lines = (i) => page.walkLines(page.blockHcm(i), W.w[i], page.wkLeast(i), W.d[i] ? W.sides[W.d[i] - 1] : "", from(i), from(i) === "rebuilt" ? W.rebuilt.projects[W.rebuilt.blocks[i]] : null, W.v[i]);
const RULE = /^Too narrow for an A, by <a href="about\/#sidewalks"/, CLOSE = "Close call: widths can be 2 feet off";

// the first draw runs before a time of day is picked, and takes the map's default
page.at(null);
assert.equal(LET[page.blockHcm(0)], G.hcm.am[0], "a grade before a time of day is set");

// the rule
assert.equal(G.under_ft, 3);
assert.deepEqual([13, 12, 11, 10, 9, 8, 0].map((w) => page.wkGrade(0, w, 12)), [0, 0, 0, 0, 1, 1, 1], "2 feet under keeps its A, 3 drops to B");
assert.deepEqual([1, 2, 3, 4, 5].map((h) => page.wkGrade(h, 0, 12)), [1, 2, 3, 4, 5], "no other letter moves");
assert.equal(page.wkGrade(0, null, 12), 0, "a width we don't know leaves the A");
assert.equal(page.wkGrade(0, 3, 0), 0, "no minimum, nothing to be under");

// every block, every time of day: the page lowers the blocks the data step counted, and says so on exactly those
for (const t of Object.keys(G.hcm)) {
  page.at(t);
  let low = 0, short = 0;
  for (let i = 0; i < N; i++) {
    if (W.f[i] < 0) { assert.equal(G.hcm[t][i], "-"); continue; }
    const h = page.blockHcm(i), g = page.blockGrade(i), u = page.wkUnder(W.w[i], page.wkLeast(i)), l = lines(i), on = h === 0 && u >= 3;
    assert.equal(g, on ? 1 : h);
    low += on;
    assert.equal(l.some((x) => RULE.test(x)), on, `${t} ${i}`);
    assert.equal(l.includes(CLOSE), h === 0 && u >= 1 && u <= 4, `${t} ${i}: 2 feet either way would change the letter`);
    assert.equal(l.includes(`${u} ${u === 1 ? "foot" : "feet"} under the City minimum`), u > 0);
    if (u === 1 || u === 2) { short++; assert.equal(g, h, "1 or 2 feet under keeps its grade"); }
    if (W.w[i] == null) { assert.match(l[0], /^Sidewalk width not known, /); assert.ok(!l.some((x) => /under the City minimum/.test(x))); }
    if (h == null) assert.ok(l.includes("Closed to cars, so no grade"));
  }
  assert.equal(low, G.counts[t].lowered, `${t}: the page and tools/travel/block-grades.py lower the same number`);
  assert.ok(short > 500, `${t}: ${short} blocks are 1 or 2 feet under`);
}

// the panel's words
page.at("am");
assert.deepEqual(page.walkLines(0, 7, 12, "", "both", null, 0).map((x) => x.replace(/<[^>]+>/g, "")), ["Sidewalk 7 feet, City minimum 12 feet", "5 feet under the City minimum", "Too narrow for an A, by our rule"]);
assert.deepEqual(page.walkLines(0, 10, 12, "", "both", null, 0), ["Sidewalk 10 feet, City minimum 12 feet", "2 feet under the City minimum", CLOSE]);
assert.deepEqual(page.walkLines(0, 11, 12, "north", "side", null, 0), ["North side sidewalk 11 feet, City minimum 12 feet", "1 foot under the City minimum", CLOSE]);
assert.deepEqual(page.walkLines(2, 7, 12, "", "both", null, 0), ["Sidewalk 7 feet, City minimum 12 feet", "5 feet under the City minimum"]);
assert.ok(page.walkLines(0, null, 12, "", "disagree", null, 0).includes("Would be B if 3 feet too narrow"));
assert.ok(!/%/.test(fn("walkLines") + fn("walkPanel")), "walking never shows a percent");

// Grant Avenue, the About page's example: a 7 foot sidewalk the manual alone gives an A
const B = J("blocks.json"), grant = B.names.indexOf("GRANT AVE");
assert.ok(B.nm.some((n, i) => n === grant && W.w[i] === 7 && page.blockHcm(i) === 0 && page.blockGrade(i) === 1), "Grant Avenue has a 7 foot sidewalk that loses its A");

// the legend and the drawing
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
assert.match(text, /We measured it on December 27, 2026/, "the curb to curb widths carry their date");
const am = G.counts.am, all = am.hcm.reduce((a, v) => a + v, 0), pct = (v) => Math.round((100 * v) / all) + "%";
assert.ok(text.includes(`it gives an A to ${pct(am.hcm[0])} of SF's blocks in the weekday AM peak`) && text.includes(`With the rule it's ${pct(am.hcm[0] - am.lowered)}.`));
console.log(`comfort-block-grades-test: ok (${Object.entries(G.counts).map(([t, c]) => t + " " + c.lowered).join(", ")} lowered)`);
