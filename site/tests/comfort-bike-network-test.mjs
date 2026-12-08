#!/usr/bin/env node
// The comfort map's all-ages bike network layer (tools/travel/comfort-map.html, bikeNetworkLayer()). Bryan, 2026-12-07,
// on the layer toggle at city zoom: "All ages bike network is almost impossible to see". Checks that the layer is a dark,
// calm colour that is not red and stands out on the light basemap, that its lines are wide enough at zoom 11 and widen
// with zoom, that a white halo sits under it, that it draws above the comfort and BCI lines, and that the legend swatch
// uses the same colour.
//
//   node site/tests/comfort-bike-network-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
const m = tpl.match(/var FAC_C = [^;]*;/);
assert.ok(m, "the template names the bike network's colour, widths and gaps (FAC_C, FAC_W, FAC_GAP)");
const S = {};
vm.runInNewContext(m[0] + "\nout.C = FAC_C; out.W = FAC_W; out.G = FAC_GAP;", { out: S });

// WCAG relative luminance and contrast
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hue = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return { h: 0, s: 0 };
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(mx + mn - 1)) };
};

assert.match(S.C, /^#[0-9a-f]{6}$/i, "the colour is a hex");
const { h, s } = hue(S.C);
assert.ok(!(s > 0.3 && (h < 30 || h > 330)), `the bike network is not red (hue ${h.toFixed(0)})`);
// the basemap is Google's light monochrome; its lightest grey is near #f5f5f5
assert.ok(contrast(S.C, "#f5f5f5") >= 7, `the bike network stands out on the basemap (contrast ${contrast(S.C, "#f5f5f5").toFixed(1)}, needs 7)`);
assert.ok(!/#ff8ab7/i.test(tpl), "the old pale pink is gone");

assert.equal(S.W.length, 4, "one width per zoom stop, 11, 13, 15, 17");
assert.equal(S.G.length, 4, "one gap per zoom stop");
assert.ok(S.W[0] >= 1.5, `each line is at least 1.5 px wide at zoom 11 (${S.W[0]})`);
assert.ok(S.W.every((w, k) => k === 0 || w > S.W[k - 1]), "the lines widen with zoom");
assert.ok(S.G.every((g, k) => k === 0 || g > S.G[k - 1]), "the gap widens with zoom");

const fn = tpl.match(/function bikeNetworkLayer\(\) \{[\s\S]*?\n  \}/);
assert.ok(fn, "bikeNetworkLayer() is in the template");
const halo = fn[0].indexOf('id: "fac-halo"'), line = fn[0].indexOf('id: "fac"');
assert.ok(halo >= 0 && line > halo, "a white halo layer is added under the bike network lines");
assert.match(fn[0], /"line-color": "#ffffff"/, "the halo is white");
assert.match(fn[0], /"line-color": FAC_C/, "the lines use FAC_C");
assert.match(fn[0], /"line-width": ramp\(W\)/, "the line width follows FAC_W by zoom");

const lay = tpl.match(/function layers\(\) \{[\s\S]*?\n  \}/)[0];
const at = (re) => lay.search(re);
assert.ok(at(/bikeNetworkLayer\(\)/) > at(/id: "bci"/) && at(/bikeNetworkLayer\(\)/) > at(/id: "bike"/), "the bike network draws above the BCI and comfort lines");

const ctx = tpl.match(/\{ id: "fac", label: "All-ages bike network"[^\n]*/);
assert.ok(ctx && /FAC_C/.test(ctx[0]), "the legend swatch uses the same colour as the map");
// every line that shows or hides the bike network shows or hides its halo too (the mode switch and the layer toggle)
const toggles = tpl.split("\n").filter((l) => /vis\("fac",|setLayoutProperty\("fac",|\["fac-halo", "fac"\]/.test(l));
assert.ok(toggles.length >= 2 && toggles.every((l) => l.includes("fac-halo")), `the halo turns on and off with the layer on every path (${toggles.length} paths)`);

console.log(`comfort bike network: ${S.C}, ${S.W[0]} px lines at zoom 11, contrast ${contrast(S.C, "#f5f5f5").toFixed(1)} on the basemap`);
