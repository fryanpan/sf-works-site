#!/usr/bin/env node
// The comfort map's colour scale (tools/travel/comfort-map.html). Bryan, 2026-12-06, on the map's key: "Is there a
// diverging scale we can use like color brewer 8-class PuOr?". Checks that the key draws ColorBrewer's 8-class PuOr in
// order, orange for few people comfortable and purple for many, that the split between the two sides is at 70%, the comfortable line (a
// block at 69% is orange and one at 71% purple, in the key's classes and in the map's line colour), and that every
// place the map colours streets or corners uses this one ramp. The browser half is comfortScale in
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

const PUOR = ["#b35806", "#e08214", "#fdb863", "#fee0b6", "#d8daeb", "#b2abd2", "#8073ac", "#542788"];
const ORANGE = PUOR.slice(0, 4), PURPLE = PUOR.slice(4);

const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
// the scale's own lines, run as the page runs them: BREAKS, LABELS, SHORT, COLORS, colorExpr() and cls()
const grab = (re, what) => { const m = tpl.match(re); assert.ok(m, `the template has ${what}`); return m[0]; };
const src = [
  grab(/var BREAKS = \[[^\]]*\];/, "BREAKS"),
  grab(/var LABELS = \[[^\]]*\];/, "LABELS"),
  grab(/var SHORT = \[[^\]]*\];/, "SHORT"),
  grab(/var COLORS = \[[^\]]*\];/, "COLORS"),
  grab(/function colorExpr\(prop\) \{[\s\S]*?\n  \}/, "colorExpr()"),
  grab(/function cls\(v\) \{[^\n]*\}/, "cls()"),
].join("\n");
const S = {};
vm.runInNewContext(src + "\nout.BREAKS = BREAKS; out.LABELS = LABELS; out.SHORT = SHORT; out.COLORS = COLORS; out.colorExpr = colorExpr; out.cls = cls;", { out: S });

assert.deepEqual([...S.COLORS], PUOR, "the comfort scale is ColorBrewer's 8-class PuOr, orange (fewest comfortable) to purple");
assert.equal(S.BREAKS.length, 7, "eight classes, seven edges");
assert.equal(S.BREAKS[3], 700, "the fourth edge, the split between orange and purple, is 70%");
assert.ok(S.BREAKS.every((b, k) => k === 0 || b > S.BREAKS[k - 1]), "the edges rise");
assert.equal(S.LABELS.length, 8);
assert.equal(S.SHORT.length, 8);

// a block at 69% and one at 71% (per mille) fall on opposite sides of the split
const at = (v) => S.COLORS[S.cls(v)];
assert.ok(ORANGE.includes(at(690)), `69% is orange (${at(690)})`);
assert.ok(PURPLE.includes(at(710)), `71% is purple (${at(710)})`);
for (let v = 0; v <= 1000; v += 5) assert.ok((v < 700 ? ORANGE : PURPLE).includes(at(v)), `${v / 10}% is on the ${v < 700 ? "orange" : "purple"} side`);

// the map's line colour: MapLibre's step expression, evaluated the way MapLibre does
const step = (e, v) => { let c = e[2]; for (let k = 3; k < e.length; k += 2) if (v >= e[k]) c = e[k + 1]; return c; };
const expr = S.colorExpr("s");
assert.equal(JSON.stringify(expr.slice(0, 2)), JSON.stringify(["step", ["get", "s"]]));
assert.ok(ORANGE.includes(step(expr, 690)) && PURPLE.includes(step(expr, 710)), "the map's lines split at 70% too");
for (let v = 0; v <= 1000; v += 5) assert.equal(step(expr, v), at(v), `the map and the key agree at ${v / 10}%`);

// the key: the site's sequential key draws the 8 colours, in order
const SK = await import(path.join(ROOT, "site", "src", "seq-key.mjs"));
const key = SK.seqKeyHtml({ id: "lvl", colors: S.COLORS, labels: S.SHORT, titles: S.LABELS, level: 0, show: false, aria: "Lowest % comfortable shown" });
const cells = [...key.matchAll(/class="sk-c[^"]*" style="background:([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual(cells, PUOR, "the key's cells are the 8 PuOr colours in order");
assert.match(tpl, /seqKey\.render\(el, \{ id: "lvl", colors: COLORS,/, "the page's key is drawn from COLORS");

// every place the map colours streets or corners uses COLORS (through colorExpr or cls), and no viridis is left
for (const use of [/"line-color": colorExpr\("s"\)/, /"circle-color": \["case", scored, colorExpr\(p\)/, /"circle-stroke-color": \["case", scored, colorExpr\(p\)/, /COLORS\[cls\(v\)\]/]) assert.match(tpl, use);
for (const v of ["#fde725", "#90d743", "#35b779", "#21918c", "#31688e", "#443983", "#440154"]) assert.ok(!tpl.toLowerCase().includes(v), `no viridis ${v} left on the comfort map`);
// the corners' legend is one item, "Intersection" (Bryan, 2026-12-06: "Drop the corner, signal, not scored legend. Just
// show one legend item for intersection."): keys() run against a stub page, at level 0 and at a level
const keysSrc = grab(/function keys\(\) \{[\s\S]*?\n  \}/, "keys()");
for (const level of [0, 3]) {
  const els = {};
  const document = { getElementById: (id) => (els[id] = els[id] || { id, hidden: false, innerHTML: "", textContent: "" }) };
  vm.runInNewContext(keysSrc + "\nkeys();", { document, COLORS: S.COLORS, lay: "both", topLay: "comfort", mode: "walk", level, scaleLegend() {}, drawn: () => "both" });
  const items = els["key-corners"].innerHTML.match(/<li>[\s\S]*?<\/li>/g) || [];
  assert.equal(items.length, 1, `level ${level}: the corners' legend has one item (${items.length})`);
  assert.match(items[0], /Intersection<\/li>$/, "named Intersection");
  assert.ok(!/Not scored|Signal|Corner/.test(els["key-corners"].innerHTML), `level ${level}: no Corner, Signal or Not scored entries`);
}
// Walking draws the corners alone (Bryan, 2026-12-06: "On walking mode, all the streets are basically fine, so they're
// useless information. Just show intersections and don't show streets"); biking draws streets and corners, as the
// Map menu picks. drawn() and setMode() run against a stub map and page.
const modeSrc = grab(/function drawn\(\) \{[^\n]*\}/, "drawn()") + "\n" + grab(/function setMode\(m\) \{[\s\S]*?\n  \}/, "setMode()");
const visible = (m, lay) => {
  const vis = {}, els = {};
  const map = { getLayer: () => true, setLayoutProperty: (id, k, v) => { if (k === "visibility") vis[id] = v; } };
  const document = { getElementById: (id) => (els[id] = els[id] || { id, hidden: false, style: {}, checked: false, value: "", parentNode: { hidden: false }, setAttribute() {} }) };
  const noop = () => {};
  vm.runInNewContext(modeSrc + "\nsetMode(M);", { M: m, mode: "walk", lay, topLay: "comfort", map, document, picked: null, injuryMode: noop, applyCornerStyle: noop, applyLevel: noop, keys: noop, select: noop, empty: noop, writeUrl: noop });
  return { ...vis, menu: !els.lay.parentNode.hidden };
};
for (const lay of ["both", "streets", "corners"]) {
  const w = visible("walk", lay);
  assert.ok(w.walk === "none" && w.bike === "none", `walking (Map menu "${lay}"): no street layer drawn`);
  assert.equal(w.corners, "visible", `walking (Map menu "${lay}"): the intersections are drawn`);
  assert.equal(w.menu, false, "walking: the Map menu is hidden");
}
const bk = visible("bike", "both");
assert.ok(bk.bike === "visible" && bk.corners === "visible" && bk.walk === "none" && bk.menu, "biking: streets and intersections both drawn, and the Map menu shown");
assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
console.log("comfort-scale-test: ok");
