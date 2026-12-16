#!/usr/bin/env node
// The story labels' colour (src/map-callouts.mjs LABEL), the one every map story's labels and leader lines use (Bryan,
// 2026-12-14, on the comfort story: "Use a more prominent color for callouts that stands out"):
//
//   - its words read on it at 4.5:1 or more (WCAG AA for text), and its line stands out on the basemap's land, #f4f4f4,
//     at 3:1 or more, for normal colour vision and simulated protanopia, deuteranopia and tritanopia;
//   - it isn't red, which the site keeps for links and emphasis (CLAUDE.md, colour rule);
//   - it is far (CIE76 delta E 15 or more) from every colour of the comfort map's ramps it sits on;
//   - and the comfort map's labels, its panel's labels and the shared map labels all draw in it, not the old near-black.
// Run: node tests/story-label-colour-test.mjs.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { LABEL, CALLOUT_CSS } from "../src/map-callouts.mjs";

const LAND = "#f4f4f4";
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// Machado, Oliveira and Fernandes 2009, severity 1.0, applied in linear RGB
const SIM = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const unlin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const sim = (h, m) => { const l = rgb(h).map(lin); return m.map((r) => unlin(Math.min(1, Math.max(0, r[0] * l[0] + r[1] * l[1] + r[2] * l[2])))); };
const lab = (c) => {
  const [r, g, b] = c.map(lin), f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const dE = (a, b) => { const p = lab(rgb(a)), q = lab(rgb(b)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

for (const [name, m] of Object.entries(SIM)) {
  const ink = sim(LABEL.ink, m), on = sim(LABEL.on, m), land = sim(LAND, m);
  assert.ok(ratio(on, ink) >= 4.5, `${name}: the words on a label read at 4.5:1 or more (${ratio(on, ink).toFixed(2)})`);
  assert.ok(ratio(ink, land) >= 3, `${name}: a label's line stands out on the basemap's land at 3:1 or more (${ratio(ink, land).toFixed(2)})`);
}

// not red: a hue outside 330 to 30 degrees, or too grey to read as any hue
const [r, g, b] = rgb(LABEL.ink), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
const hue = !d ? 0 : mx === r ? (60 * ((g - b) / d) + 360) % 360 : mx === g ? 60 * ((b - r) / d) + 120 : 60 * ((r - g) / d) + 240;
assert.ok(d < 0.15 || (hue > 30 && hue < 330), `the label colour isn't red (hue ${Math.round(hue)})`);

// far from the comfort map's ramps (its published page, built from tools/travel/comfort-map.html)
const TOOL = fs.readFileSync(path.resolve(import.meta.dirname, "../data/comfort-map/page.html"), "utf8");
const ramp = (re) => { const m = TOOL.match(re); assert.ok(m, `comfort-map page.html: no ${re}`); return [...m[1].matchAll(/#[0-9a-fA-F]{6}\b/g)].map((x) => x[0].toLowerCase()); };
const ramps = { biking: ramp(/bike: \{[\s\S]*?COLORS: (\[[^\]]*\])/), walking: ramp(/walk: \{[\s\S]*?COLORS: (\[[^\]]*\])/), HIN: ramp(/HIN_C = ("#[0-9a-f]{6}")/) };
for (const [name, cs] of Object.entries(ramps)) for (const c of cs) assert.ok(dE(LABEL.ink, c) >= 15, `the label colour stands apart from the ${name} ramp's ${c} (delta E ${dE(LABEL.ink, c).toFixed(1)})`);

// every story label draws in it
const comfort = (await import("../src/pages/transportation-comfort-map.mjs")).render();
const rule = (sel) => { const i = comfort.indexOf(sel + " {"); assert.ok(i >= 0, `comfort map: no ${sel} rule`); return comfort.slice(i, comfort.indexOf("}", i)); };
assert.match(rule(".callout span"), new RegExp(`background: ${LABEL.ink}; color: ${LABEL.on}`), "a street's label");
assert.match(rule(".callout svg line, .callout svg circle"), new RegExp(`stroke: ${LABEL.ink}`), "and its leader line");
assert.match(rule(".fx-card"), new RegExp(`background: ${LABEL.ink}; color: ${LABEL.on}`), "a corner's panel label");
assert.match(rule(".fx-lines"), new RegExp(`stroke: ${LABEL.ink}`), "and its line");
assert.match(CALLOUT_CSS, new RegExp(`\\.sf-callout span \\{[^}]*background: ${LABEL.ink}; color: ${LABEL.on}`), "the shared map labels");

// The injury story's chart callout (Pedestrian violation) takes the same label colour (Bryan, 2026-12-14: "should use
// standard callout color that stands out against the map background").
{
  const { pages, STORY_PATH } = await import("../src/pages/embed-street-safety.mjs");
  const html = pages().find((p) => p.path === STORY_PATH.replace(/\/$/, "")).html;
  assert.match(html, new RegExp(`\\.sst-callout \\{[^}]*background: ${LABEL.ink}; color: ${LABEL.on}`), "the injury story's callout");
  assert.match(html, new RegExp(`\\.sst-callout-line line \\{ stroke: ${LABEL.ink}`), "and its line");
}
assert.doesNotMatch(CALLOUT_CSS, /#15181c/, "with no old near-black line left");

console.log(`story-label-colour-test: ok (${LABEL.ink}: words ${ratio(rgb(LABEL.on), rgb(LABEL.ink)).toFixed(1)}:1, line on land ${ratio(rgb(LABEL.ink), rgb(LAND)).toFixed(1)}:1)`);
