#!/usr/bin/env node
// The comfort map's colour scale (tools/travel/comfort-map.html). Bryan, 2026-12-06, on the map's key: "Is there a
// diverging scale we can use like color brewer 8-class PuOr?". Checks that the key draws ColorBrewer's 8-class PuOr in
// order, orange for few people comfortable and purple for many, that the split between the two sides is at 70%, the comfortable line (a
// block at 69% is orange and one at 71% purple, in the key's classes and in the map's line colour), that the streets
// use this one ramp. Walking (Bryan, 2026-12-08: "Not as a comfort %", then HCM's letter grades at corners only) is a
// grade, A (calmest) to F, and no walking label prints a "%". Bryan, 2026-12-08: "please continue to use a diverging
// scale with the middle at B and keep the scale in order A-F": B is the scale's lightest colour, F to C on PuOr's orange
// arm darkening toward F, A a PuOr purple, and every walking key lists the grades A first.
// The browser half is comfortScale in tests/map-pages-browser-test.mjs.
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
  "var mode = 'bike';",
  grab(/function asc\(c\) \{[^\n]*\}/, "asc()"),
  grab(/function colorExpr\(prop, m\) \{[\s\S]*?\n  \}/, "colorExpr()"),
  grab(/function cls\(v, m\) \{[^\n]*\}/, "cls()"),
  grab(/var GRADES = [^\n]*/, "GRADES"),
  grab(/function wv\(g\) \{[^\n]*\}/, "wv()"),
  grab(/function gradeText\(g\) \{[^\n]*\}/, "gradeText()"),
  grab(/function gradeColor\(g\) \{[^\n]*\}/, "gradeColor()"),
].join("\n");
const S = {};
vm.runInNewContext(src + "\nout.SCALES = SCALES; out.colorExpr = colorExpr; out.cls = cls; out.GRADES = GRADES; out.wv = wv; out.gradeText = gradeText; out.gradeColor = gradeColor;", { out: S });

// PuOr's orange arm and purple arm: every orange is warmer (more red than blue), every purple cooler
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const isOrange = (h) => { const [r, , b] = rgb(h); return r > b; };
const step = (e, v) => { let c = e[2]; for (let k = 3; k < e.length; k += 2) if (v >= e[k]) c = e[k + 1]; return c; };
assert.deepEqual(Object.keys(S.SCALES), ["walk", "bike"], "a scale per mode");
const c = S.SCALES.bike;
assert.equal(c.COLORS.length, c.BREAKS.length + 1, "one more class than edges");
assert.equal(c.LABELS.length, c.COLORS.length, "a label per class");
assert.equal(c.EDGES.length, c.COLORS.length + 1, "a boundary number either side of each class");
assert.ok(c.BREAKS.every((b, k) => k === 0 || b > c.BREAKS[k - 1]), "the edges rise");
assert.ok(c.BREAKS.includes(700), "70% is a class edge");
assert.ok(c.EDGES.includes("70"), "the key prints 70");
// the split at 70%: a block at 69% is orange and one at 71% purple, in the key's class and in the map's line colour
const at = (v) => c.COLORS[S.cls(v, "bike")];
for (let v = 0; v <= 1000; v += 5) assert.equal(isOrange(at(v)), v < 700, `${v / 10}% is on the ${v < 700 ? "orange" : "purple"} side (${at(v)})`);
const expr = S.colorExpr("s", "bike");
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
assert.match(tpl, /"line-color": colorExpr\("s", "bike"\)/);
for (const v of ["#fde725", "#90d743", "#35b779", "#21918c", "#31688e", "#443983", "#440154"]) assert.ok(!tpl.toLowerCase().includes(v), `no viridis ${v} left on the comfort map`);

// Walking: a grade, A (calmest) to F, never a percent (Bryan, 2026-12-08). The scale's labels, the key's edges, the
// grade text and every string in the walking key and the intersection panel carry no "%".
const w = S.SCALES.walk;
assert.deepEqual([...S.GRADES], ["A", "B", "C", "D", "E", "F"], "grades A to F only");
assert.deepEqual([...w.LABELS], ["Grade A", "Grade B", "Grade C", "Grade D", "Grade E", "Grade F"], "a label per grade, A to F");
assert.deepEqual([...w.EDGES].filter(Boolean), ["A", "B", "C", "D", "E", "F"], "the key's grades run A to F");
assert.equal(w.COLORS.length, 6, "six colours");
for (const t of [...w.LABELS, ...w.EDGES]) assert.ok(!t.includes("%"), `walking label "${t}" has no %`);
for (let g = 0; g < 6; g++) {
  assert.equal(S.gradeText(g), "Grade " + "ABCDEF"[g]);
  // the map's corner colour and the key's swatch agree on every grade
  assert.equal(step(S.colorExpr("w", "walk"), S.wv(g)), S.gradeColor(g), `grade ${"ABCDEF"[g]}: map and key agree`);
}
assert.equal(S.gradeText(null), "No grade");
const lumW = (h) => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// diverging at B: B is the lightest, lightness falls away from it on each side, F to C are orange and A purple
const B = 1;
for (let k = 0; k < 6; k++) if (k !== B) assert.ok(lumW(w.COLORS[k]) < lumW(w.COLORS[B]), `grade ${"ABCDEF"[k]} is darker than the middle, B`);
for (let k = B + 2; k < 6; k++) assert.ok(lumW(w.COLORS[k]) < lumW(w.COLORS[k - 1]), `grade ${"ABCDEF"[k]} is darker than ${"ABCDEF"[k - 1]}`);
for (let k = 2; k < 6; k++) assert.ok(isOrange(w.COLORS[k]), `grade ${"ABCDEF"[k]} is on the orange arm`);
assert.ok(!isOrange(w.COLORS[0]), "grade A is on the purple arm");
const [br, bg, bb] = rgb(w.COLORS[B]);
assert.ok(Math.max(br, bg, bb) - Math.min(br, bg, bb) < 40, "B is a near-neutral");
assert.ok(lumW(w.COLORS[B]) < 225, "B is darker than the basemap's land, so the dot still shows");
assert.notEqual(w.COLORS[B].toLowerCase(), "#b9bec5", "B is not the unscored corners' grey");
// the walking key lists A first, and the story's key draws one swatch per grade in that order
const wkey = grab(/gk\.innerHTML = GRADES\.map[\s\S]*?\.join\(""\)/, "the walking key list");
assert.match(wkey, /gradeColor\(k\)/, "the walking key's swatches come from gradeColor()");
assert.match(tpl, /if \(walk\) \{\s*bar = '<div class="skey-r">' \+ SCALES\.walk\.COLORS\.map\(function \(c, k\) \{ return '<span style="background:' \+ c \+ '"><i class="g">' \+ GRADES\[k\]/, "the story's walking key runs A to F");
assert.ok(!/ed = \["E", "D", "C", "B", "A"\]/.test(tpl), "no F-to-A story key left");
for (const [re, what] of [[/function scaleLegend\(\) \{[\s\S]*?\n  \}/, "the walking key"], [/function reasons\(x, r, st\) \{[\s\S]*?\n  \}/, "the crossing reasons"],
  [/function cornerPanel\(k, cd, pt\) \{[\s\S]*?\n  \}/, "the intersection panel"]]) {
  const body = grab(re, what);
  const walkPart = what === "the walking key" ? body.slice(body.indexOf('if (mode === "walk")'), body.indexOf("return;", body.indexOf('if (mode === "walk")'))) : body;
  assert.ok(!/%/.test(walkPart.replace(/\/\/[^\n]*/g, "")), `${what} prints no %`);
}
assert.match(tpl, /mode === "walk" \? "Grade A \(calmest\) to F \(highest stress\)"/, "the walking key's title");
// the biking % key is hidden on walking by style, since .seq-key's display rule outranks [hidden]
assert.match(tpl, /el\.style\.display = mode === "walk" \? "none" : "";/, "the % key is hidden on the walking map");
// Walking draws the corners alone, and biking opens on the streets alone; its trial intersections layer is its own
// switch, never the walking grades
assert.match(tpl, /function drawn\(\) \{ return mode === "walk" \? "corners" : lay; \}/);
assert.match(tpl, /mode = "bike", lay = "streets"/);
assert.match(tpl, /setLayoutProperty\("corners", "visibility", m === "walk" && topLay === "comfort"/, "biking never draws the walking grades");
assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
console.log("comfort-scale-test: ok");
