#!/usr/bin/env node
// The comfort map's colour scale (tools/travel/comfort-map.html). Bryan, 2026-12-06, on the map's key: "Is there a
// diverging scale we can use like color brewer 8-class PuOr?". Checks that the key draws ColorBrewer's 8-class PuOr in
// order, orange for few people comfortable and purple for many, that the split between the two sides is at 70%, the comfortable line (a
// block at 69% is orange and one at 71% purple, in the key's classes and in the map's line colour), that the streets
// use this one ramp, and that the map is biking streets only (no walking mode, no corner layer). The browser half is comfortScale in
// tests/map-pages-browser-test.mjs.
//
//   node site/tests/comfort-scale-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
const grab = (re, what) => { const m = tpl.match(re); assert.ok(m, `the template has ${what}`); return m[0]; };
// the scale's own lines, run as the page runs them: SCALES (biking's scale), colorExpr() and cls()
const src = [
  grab(/var SCALES = \{[\s\S]*?\n  \};/, "SCALES"),
  grab(/function colorExpr\(prop\) \{[\s\S]*?\n  \}/, "colorExpr()"),
  grab(/function cls\(v\) \{[^\n]*\}/, "cls()"),
].join("\n");
const S = {};
vm.runInNewContext(src + "\nout.SCALES = SCALES; out.colorExpr = colorExpr; out.cls = cls;", { out: S });

// PuOr's orange arm and purple arm: every orange is warmer (more red than blue), every purple cooler
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const isOrange = (h) => { const [r, , b] = rgb(h); return r > b; };
const step = (e, v) => { let c = e[2]; for (let k = 3; k < e.length; k += 2) if (v >= e[k]) c = e[k + 1]; return c; };
// The map is biking only (Bryan, 2026-12-08, docs/decisions/street-safety.md: blocks only, intersections add wait
// time, walking counts by time): one scale.
assert.deepEqual(Object.keys(S.SCALES), ["bike"], "one scale, biking's");
const c = S.SCALES.bike;
assert.equal(c.COLORS.length, c.BREAKS.length + 1, "one more class than edges");
assert.equal(c.LABELS.length, c.COLORS.length, "a label per class");
assert.equal(c.EDGES.length, c.COLORS.length + 1, "a boundary number either side of each class");
assert.ok(c.BREAKS.every((b, k) => k === 0 || b > c.BREAKS[k - 1]), "the edges rise");
assert.ok(c.BREAKS.includes(700), "70% is a class edge");
assert.ok(c.EDGES.includes("70"), "the key prints 70");
// the split at 70%: a block at 69% is orange and one at 71% purple, in the key's class and in the map's line colour
const at = (v) => c.COLORS[S.cls(v)];
for (let v = 0; v <= 1000; v += 5) assert.equal(isOrange(at(v)), v < 700, `${v / 10}% is on the ${v < 700 ? "orange" : "purple"} side (${at(v)})`);
const expr = S.colorExpr("s");
assert.equal(JSON.stringify(expr.slice(0, 2)), JSON.stringify(["step", ["get", "s"]]));
for (let v = 0; v <= 1000; v += 5) assert.equal(step(expr, v), at(v), `the map and the key agree at ${v / 10}%`);
// lightness carries the distance from 70%: the colours lighten toward the split from each side
const lum = (h) => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const split = c.BREAKS.indexOf(700) + 1;
for (let k = 1; k < split; k++) assert.ok(lum(c.COLORS[k]) > lum(c.COLORS[k - 1]), "the oranges lighten toward 70%");
for (let k = split + 1; k < c.COLORS.length; k++) assert.ok(lum(c.COLORS[k]) < lum(c.COLORS[k - 1]), "the purples darken away from 70%");

// the key: the site's sequential key draws the scale's colours, in order
const SK = await import(path.join(ROOT, "site", "src", "seq-key.mjs"));
const key = SK.seqKeyHtml({ id: "lvl", colors: c.COLORS, labels: c.EDGES, titles: c.LABELS, level: 0, aria: "Lowest % comfortable shown" });
const cells = [...key.matchAll(/class="sk-c[^"]*" style="background:([^"]+)"/g)].map((x) => x[1]);
assert.deepEqual(cells, [...c.COLORS], "the key's cells are the scale's colours in order");
assert.match(tpl, /seqKey\.render\(el, \{ id: "lvl", colors: COLORS,/, "the page's key is drawn from COLORS");

// the streets are coloured on this one ramp, and no viridis is left
assert.match(tpl, /"line-color": colorExpr\("s"\)/);
for (const v of ["#fde725", "#90d743", "#35b779", "#21918c", "#31688e", "#443983", "#440154"]) assert.ok(!tpl.toLowerCase().includes(v), `no viridis ${v} left on the comfort map`);

// Blocks only, biking only (Bryan, 2026-12-08, "Drop intersection comfort scores; intersections add wait time only"):
// no Walking or Biking switch, no Streets / Intersections / Both switch, no corner layer, panel or legend, and no
// corners.json fetched.
for (const [re, what] of [[/id="m-walk"|id="m-bike"/, "a Walking / Biking switch"], [/id="lay"/, "a Streets / Intersections / Both switch"],
  [/corners\.json/, "a corners.json fetch"], [/id: "corners"/, "a corner layer"], [/function cornerPanel\(/, "a corner panel"],
  [/function drawMoves\(/, "a corner's crossing bars"], [/id="key-corners"|leg-int/, "an Intersection legend item"],
  [/SCALES\.walk|colorExpr\("s", "walk"\)|id: "walk"/, "a walking scale or layer"], [/Injuries to people walking/, "walking injuries"]]) {
  assert.ok(!re.test(tpl), `the comfort map has no ${what}`);
}
// an old link or story step asking for walking or corners reads as the biking streets view
const sfq = grab(/function stateFromQuery\(q\) \{[\s\S]*?\n  \}/, "stateFromQuery()");
const out = {};
vm.runInNewContext(sfq + "\nout.st = stateFromQuery(new URLSearchParams('mode=walk&lay=corners&corner=12&ctx=only,hin'));",
  { out, URLSearchParams, CTX_ALIAS: {}, D: {}, areaKey: (v) => v, document: { getElementById: (id) => (id === "cx-hin" ? {} : null) } });
assert.deepEqual(JSON.parse(JSON.stringify(out.st)), { ctx: ["hin"] }, "mode=walk, lay=corners and corner= are dropped");
assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
console.log("comfort-scale-test: ok");
