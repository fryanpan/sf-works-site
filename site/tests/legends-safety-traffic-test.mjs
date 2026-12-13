#!/usr/bin/env node
// The white paper's Part 1.7 (through-traffic) and Part 1.8 (injuries) maps draw every binned colour key as the site's
// sequential key (src/seq-key.mjs): a number at each boundary between steps, ends included, over one bar of adjoining
// colour cells, the colours from one sequential ramp so lightness carries the order. Bryan, 2026-12-12, on the white
// paper: "make the Average wait time per day a standard range legend with sequential categorical colors. The current
// legend is hard to read. Please make sure all legends comply with this". And "For all issues I find, please make sure
// we have automated tests."
//
// Checks:
//   1. Rush-Hour Traffic (tools/street-safety/side-street-traffic.py's page.html and the doc embed): the cars-a-minute
//      key is the sequential key with no slider, N + 1 boundary numbers for N cells, each cell's range and block count
//      on hover; the embed carries the key's script and style, and the site page is given them.
//   2. The traffic story map (src/traffic-map/map.js): its key is the same sequential key in every focus, and a focus
//      fades the steps under it rather than dropping them.
//   3. The colours of each key run in lightness order.
// Not checked, because none is a binned scale: the Street Safety story's injury heat ramp (a density with no unit to
// print at a boundary), its severity and travel-mode icons, the HIN lines, and the request dots (unordered,
// Observable 10).
//
//   node site/tests/legends-safety-traffic-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const SK = await import(path.join(ROOT, "site", "src", "seq-key.mjs"));
const skJs = SK.SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, "");
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log(`ok ${n} ${name}`); };

// CIELAB L* of a #rrggbb colour
function lightness(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}
const monotonic = (cols, what) => {
  const L = cols.map(lightness);
  const down = L.every((v, i) => i === 0 || v < L[i - 1]), up = L.every((v, i) => i === 0 || v > L[i - 1]);
  assert.ok(down || up, `${what}: the colours' lightness doesn't run in order (${L.map((v) => v.toFixed(0)).join(", ")})`);
};
// one sequential key in html: its cells, its boundary numbers, no slider
function seqKeyIn(html, what) {
  const cells = [...html.matchAll(/class="sk-c[^"]*" style="background:(#[0-9a-f]{6})"/gi)].map((m) => m[1]);
  const nums = [...html.matchAll(/<span class="sk-l[^"]*" style="left:[\d.]+%">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.ok(cells.length >= 3, `${what}: no sequential key's colour cells (sk-c)`);
  assert.equal(nums.length, cells.length + 1, `${what}: ${cells.length} cells need ${cells.length + 1} boundary numbers (sk-l), got ${nums.length}`);
  for (const v of nums) assert.match(v, /^\d/, `${what}: boundary label "${v}" isn't a number`);
  assert.ok(!/<input type="range"/.test(html), `${what}: a map with no controls carries a slider`);
  monotonic(cells, what);
  return { cells, nums };
}

await test("Rush-Hour Traffic: the cars-a-minute key is the sequential key, in the site page and the doc embed", async () => {
  const page = fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/page.html"), "utf8");
  const emb = fs.readFileSync(path.join(ROOT, "site/data/embeds/side-street-traffic.html"), "utf8");
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/data.json"), "utf8"));
  for (const [what, html] of [["page.html", page], ["embed", emb]]) {
    assert.match(html, /<div class="seq-key" id="kv" style="--n:5"><\/div>/, `${what}: the key's box isn't the sequential key`);
    assert.ok(!/VC\.map\(function \(col, i\) \{ return '<li>/.test(html), `${what}: the key is still one line per range`);
    const src = html.match(/\/\/ BEGIN vKey[^\n]*\n([\s\S]*?)\n\s*\/\/ END vKey/);
    assert.ok(src, `${what}: no vKey() between its BEGIN and END markers`);
    const VC = JSON.parse(html.match(/var VC = (\[[^\]]*\])/)[1]);
    const VL = JSON.parse(html.match(/VL = (\[[^\]]*\])/)[1]);
    const ctx = { window: {} };
    vm.runInNewContext(skJs, ctx);
    const vKey = new Function("window", "VC", "VL", "n0", src[1] + "\nreturn vKey;")(ctx.window, VC, VL, (v) => Math.round(v).toLocaleString("en-US"));
    const h = vKey([10, 20, 30, 40, 50], 18);
    const { cells, nums } = seqKeyIn(h, what);
    assert.deepEqual(cells, VC, `${what}: the key's cells aren't the map's colours`);
    assert.deepEqual(nums, ["0", "1", "2", "4", "10", "18"], `${what}: the boundary numbers`);
    assert.match(h, /title="2 to 4 a minute: 30 blocks"/, `${what}: a cell's range and count on hover`);
    // the top boundary is the busiest block drawn, cars a minute rounded up (p[1] is cars an hour)
    assert.match(src[1] + html, /function vTop\(\)/, `${what}: no vTop() for the key's top number`);
    assert.ok(D.p.some((p) => p[0] === 4), "no block in the top class");
  }
  assert.ok(emb.includes("window.seqKey = "), "the embed doesn't carry the key's script");
  assert.ok(emb.includes(".seq-key .sk-c"), "the embed doesn't carry the key's style");
  assert.ok(!emb.includes("__SEQ_KEY__"), "the embed's key placeholder is unfilled");
  assert.ok(page.includes("__SEQ_KEY__"), "page.html has no place for the site page to put the key's script");
  const site = (await import(path.join(ROOT, "site/src/pages/transportation-side-street-traffic.mjs"))).render();
  assert.ok(site.includes("window.seqKey = ") && !site.includes("__SEQ_KEY__"), "the site page doesn't carry the key's script");
});

await test("the traffic story map's key is the sequential key, and a focus fades the steps under it", async () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(skJs, ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "site/src/traffic-map/map.js"), "utf8"), ctx);
  const TM = ctx.window.TrafficMap;
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/data.json"), "utf8"));
  for (const [focus, lo] of [[null, 0], ["busy", 2], ["busy4", 3]]) {
    const h = TM.keyHtml({ ...TM.DEFAULTS, focus }, D);
    const { cells, nums } = seqKeyIn(h, `story key, focus ${focus}`);
    assert.deepEqual(cells, [...TM.colours.VC]);
    assert.deepEqual(nums.slice(0, 5), ["0", "1", "2", "4", "10"]);
    assert.ok(+nums[5] > 10, `the top number ${nums[5]} is the busiest block drawn`);
    const off = [...h.matchAll(/class="sk-c([^"]*)"/g)].map((m) => /\boff\b/.test(m[1]));
    assert.deepEqual(off, [0, 1, 2, 3, 4].map((k) => k < lo), `focus ${focus}: the faded steps`);
  }
  const story = await import(path.join(ROOT, "site/src/traffic-map/story.mjs"));
  assert.ok(story.HEAD.includes(".seq-key .sk-c"), "a traffic story page doesn't carry the key's style");
  assert.ok(story.scripts().indexOf("window.seqKey = ") >= 0 && story.scripts().indexOf("window.seqKey = ") < story.scripts().indexOf("TrafficMap"), "a traffic story page doesn't load the key's script before the map");
});

console.log(`legends-safety-traffic-test: ${n} passed`);
