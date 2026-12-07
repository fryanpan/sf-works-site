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

const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
const grab = (re, what) => { const m = tpl.match(re); assert.ok(m, `the template has ${what}`); return m[0]; };
// the scale's own lines, run as the page runs them: SCALES (one scale per mode), colorExpr() and cls()
const src = [
  grab(/var SCALES = \{[\s\S]*?\n  \};/, "SCALES"),
  "var mode = 'walk';",
  grab(/function colorExpr\(prop, m\) \{[\s\S]*?\n  \}/, "colorExpr()"),
  grab(/function cls\(v, m\) \{[^\n]*\}/, "cls()"),
].join("\n");
const S = {};
vm.runInNewContext(src + "\nout.SCALES = SCALES; out.colorExpr = colorExpr; out.cls = cls;", { out: S });

// PuOr's orange arm and purple arm: every orange is warmer (more red than blue), every purple cooler
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const isOrange = (h) => { const [r, , b] = rgb(h); return r > b; };
const step = (e, v) => { let c = e[2]; for (let k = 3; k < e.length; k += 2) if (v >= e[k]) c = e[k + 1]; return c; };
for (const m of ["walk", "bike"]) {
  const c = S.SCALES[m];
  assert.equal(c.COLORS.length, c.BREAKS.length + 1, `${m}: one more class than edges`);
  assert.equal(c.LABELS.length, c.COLORS.length, `${m}: a label per class`);
  assert.equal(c.EDGES.length, c.COLORS.length + 1, `${m}: a boundary number either side of each class`);
  assert.ok(c.BREAKS.every((b, k) => k === 0 || b > c.BREAKS[k - 1]), `${m}: the edges rise`);
  assert.ok(c.BREAKS.includes(700), `${m}: 70% is a class edge`);
  assert.ok(c.EDGES.includes("70"), `${m}: the key prints 70`);
  // the split at 70%: a block at 69% is orange and one at 71% purple, in the key's class and in the map's line colour
  const at = (v) => c.COLORS[S.cls(v, m)];
  for (let v = 0; v <= 1000; v += 5) assert.equal(isOrange(at(v)), v < 700, `${m}: ${v / 10}% is on the ${v < 700 ? "orange" : "purple"} side (${at(v)})`);
  const expr = S.colorExpr("s", m);
  assert.equal(JSON.stringify(expr.slice(0, 2)), JSON.stringify(["step", ["get", "s"]]));
  for (let v = 0; v <= 1000; v += 5) assert.equal(step(expr, v), at(v), `${m}: the map and the key agree at ${v / 10}%`);
  // lightness carries the distance from 70%: the colours lighten toward the split from each side
  const lum = (h) => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const split = c.BREAKS.indexOf(700) + 1;
  for (let k = 1; k < split; k++) assert.ok(lum(c.COLORS[k]) > lum(c.COLORS[k - 1]), `${m}: the oranges lighten toward 70%`);
  for (let k = split + 1; k < c.COLORS.length; k++) assert.ok(lum(c.COLORS[k]) < lum(c.COLORS[k - 1]), `${m}: the purples darken away from 70%`);
}
assert.deepEqual([...S.SCALES.walk.COLORS.slice(0, 4)], ["#b35806", "#e08214", "#fdb863", "#fee0b6"], "walking's oranges are the 8-class PuOr's");

// the key: the site's sequential key draws the mode's colours, in order
const SK = await import(path.join(ROOT, "site", "src", "seq-key.mjs"));
for (const m of ["walk", "bike"]) {
  const c = S.SCALES[m];
  const key = SK.seqKeyHtml({ id: "lvl", colors: c.COLORS, labels: c.EDGES, titles: c.LABELS, level: 0, aria: "Lowest % comfortable shown" });
  const cells = [...key.matchAll(/class="sk-c[^"]*" style="background:([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(cells, [...c.COLORS], `${m}: the key's cells are the scale's colours in order`);
}
assert.match(tpl, /seqKey\.render\(el, \{ id: "lvl", colors: COLORS,/, "the page's key is drawn from COLORS");
assert.match(tpl, /function useScale\(m\) \{[^\n]*COLORS = c\.COLORS;/, "the mode switch swaps the scale");

// every place the map colours streets or corners uses the mode's scale, and no viridis is left
for (const use of [/"line-color": colorExpr\("s", "walk"\)/, /"line-color": colorExpr\("s", "bike"\)/, /colorExpr\(p, p === "w" \? "walk" : "bike"\)/]) assert.match(tpl, use);
for (const v of ["#fde725", "#90d743", "#35b779", "#21918c", "#31688e", "#443983", "#440154"]) assert.ok(!tpl.toLowerCase().includes(v), `no viridis ${v} left on the comfort map`);
// the Legend has one item per kind of mark drawn, Intersection and Street, in charcoal (Bryan, 2026-12-06: "Show
// intersection and show a line for street"); the switch's hidden mark loses its item. keys() runs against a stub page.
const keysSrc = grab(/function keys\(\) \{[\s\S]*?\n  \}/, "keys()");
for (const [d, want] of [["both", [false, false]], ["streets", [true, false]], ["corners", [false, true]]]) {
  const els = {};
  const document = { getElementById: (id) => (els[id] = els[id] || { id, hidden: false, innerHTML: "", textContent: "" }), querySelector: () => ({ textContent: "" }) };
  vm.runInNewContext(keysSrc + "\nkeys();", { document, mode: "bike", topLay: "comfort", clickHint() {}, scaleLegend() {}, drawn: () => d });
  const h = els["key-corners"].innerHTML;
  assert.match(h, /<li id="leg-int"( hidden)?>[\s\S]*Intersection<\/li>/, "an Intersection item");
  assert.match(h, /<li id="leg-st"( hidden)?>[\s\S]*Street<\/li>/, "a Street item");
  assert.equal(/id="leg-int" hidden/.test(h), want[0], `${d}: Intersection ${want[0] ? "hidden" : "shown"}`);
  assert.equal(/id="leg-st" hidden/.test(h), want[1], `${d}: Street ${want[1] ? "hidden" : "shown"}`);
  assert.ok(!/Not scored|Signal|Corner/.test(h), `${d}: no Corner, Signal or Not scored entries`);
}
// Walking draws the corners alone (Bryan, 2026-12-06: "On walking mode, all the streets are basically fine, so they're
// useless information. Just show intersections and don't show streets"); biking draws streets and corners, as the
// Map menu picks. drawn() and setMode() run against a stub map and page.
const modeSrc = grab(/function drawn\(\) \{[^\n]*\}/, "drawn()") + "\n" + grab(/function setMode\(m\) \{[\s\S]*?\n  \}/, "setMode()");
const visible = (m, lay) => {
  const vis = {}, els = {};
  const map = { getLayer: () => true, setPaintProperty() {}, setLayoutProperty: (id, k, v) => { if (k === "visibility") vis[id] = v; } };
  const document = { getElementById: (id) => (els[id] = els[id] || { id, hidden: false, style: {}, checked: false, value: "", parentNode: { hidden: false }, setAttribute() {} }) };
  const noop = () => {};
  vm.runInNewContext(modeSrc + "\nsetMode(M);", { M: m, mode: "walk", lay, topLay: "comfort", map, document, picked: null, level: 0, BREAKS: S.SCALES.walk.BREAKS, useScale: noop, CTX: [], movesColor: noop, topUi: noop, injuryMode: noop, applyCornerStyle: noop, applyLevel: noop, keys: noop, select: noop, empty: noop, writeUrl: noop });
  return { ...vis, menu: !els.lay.hidden };
};
for (const lay of ["both", "streets", "corners"]) {
  const w = visible("walk", lay);
  assert.ok(w.walk === "none" && w.bike === "none", `walking (Map menu "${lay}"): no street layer drawn`);
  assert.equal(w.corners, "visible", `walking (Map menu "${lay}"): the intersections are drawn`);
  assert.equal(w.menu, false, "walking: the Map menu is hidden");
}
// biking: the Streets / Intersections / Both switch (Bryan, 2026-12-06: "On bike map mode, use our standard component
// library to toggle between showing streets, intersections, or both"), the comfort map's segmented buttons, Both first
const sw = tpl.match(/<div class="seg" role="group" aria-label="What the map draws" id="lay">([\s\S]*?)<\/div>/);
assert.ok(sw, "the biking map's switch is the segmented buttons the mode switch uses");
assert.deepEqual([...sw[1].matchAll(/data-lay="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => m.slice(1).join(" ")), ["streets true Streets", "corners false Intersections", "both false Both"], "three options, Streets by default");
assert.ok(!/<select id="lay"/.test(tpl), "no Map menu");
for (const [lay, want] of [["both", ["visible", "visible"]], ["streets", ["visible", "none"]], ["corners", ["none", "visible"]]]) {
  const bk = visible("bike", lay);
  assert.ok(bk.bike === want[0] && bk.corners === want[1] && bk.walk === "none" && bk.menu, `biking, ${lay}: streets ${want[0]}, intersections ${want[1]}, switch shown`);
}
// the corners always draw Corners first (Bryan, 2026-12-06: "use Corners first mode and drop the corners selector")
assert.ok(!/id="cst"|<select id=\\?"cst/.test(tpl), "no corner-style selector");
const ST = {};
vm.runInNewContext(grab(/var STYLES = \{[\s\S]*?\n  \};/, "STYLES") + "\n" + grab(/var cstyle = [^;]*;/, "cstyle") + "\nout.STYLES = STYLES; out.cstyle = cstyle;", { out: ST });
assert.deepEqual(Object.keys(ST.STYLES), ["corners"], "one style");
assert.equal(ST.STYLES.corners.label, "Corners first");
assert.equal(ST.cstyle, "corners");
assert.match(tpl, /setCornerStyle\("corners", a\);/, "an old link's cst= is ignored");
// Biking's corners are 1.3 times their old size at every zoom, with a white outline of 1 px or more, and draw above
// the streets (Bryan, 2026-12-06: "On bike map mode, make the intersections more prominent slightly"); walking keeps
// its sizes
const R = {};
vm.runInNewContext(grab(/var CORNER_R = \{[^\n]*\};/, "CORNER_R") + "\nout.R = CORNER_R;", { out: R });
// the old size was the old Balanced style's: CORNER_R times 1.05
const OLD_BIKE = [[11, 1.2], [13, 2], [14, 3.2], [15, 5], [17, 7]].map(([z, r]) => [z, r * 1.05]), OLD_WALK = [[11, 1.6], [13, 2.8], [14, 4.5], [15, 7.5], [17, 10.5]];
assert.equal(JSON.stringify(R.R.walk), JSON.stringify(OLD_WALK), "walking's corner sizes are unchanged");
for (const [z, r] of OLD_BIKE) {
  const now = R.R.bike.find((x) => x[0] === z), cs = ST.STYLES.corners.cs;
  assert.ok(now && now[1] * cs >= 1.25 * r - 1e-9, `biking's corner radius at zoom ${z} is 1.25 times the old ${r} or more (${now && now[1] * cs})`);
}
assert.match(tpl, /14, p === "b" \? Math\.max\(1, V\.cw\) : V\.cw, 17, p === "b" \? Math\.max\(1, 1\.4 \* V\.cw\)/, "biking's corners get a white outline of 1 px or more from zoom 14");
const order = ["walk", "bike", "corners"].map((id) => tpl.indexOf(`map.addLayer({ id: "${id}",`));
assert.ok(order.every((x) => x > 0) && order[2] > order[1] && order[2] > order[0], "the corners draw above the streets");
assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
console.log("comfort-scale-test: ok");
