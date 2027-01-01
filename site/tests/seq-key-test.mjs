#!/usr/bin/env node
// Tests the site's sequential key with its slider (src/seq-key.mjs). Bryan, 2026-12-06, on the Muni crowding map's
// key: "Let's please have a standard component for sequential ranges and add a slider to let me filter and just show
// the worst crowding." Checks the key's markup and its map filter, and that the Muni crowding map and the comfort map
// both draw this one component rather than keys of their own. The browser half (the slider hiding the lower steps on
// each map) is in tests/muni-overview-maps-browser-test.mjs and tests/map-pages-browser-test.mjs (comfortScale).
//
//   node site/tests/seq-key-test.mjs
//
// Part of `npm run check` in site/, through tests/muni-overview-maps-test.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const SK = await import(path.join(ROOT, "site", "src", "seq-key.mjs"));

// the browser's window.seqKey, from the same script the pages carry
const ctx = { window: {} };
vm.runInNewContext(SK.SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
const sk = ctx.window.seqKey;
assert.equal(typeof sk.render, "function");

// markup: a number at each boundary (N + 1 for N steps) over the colour cells, then one slider; the steps under the
// level faded, and the numbers under the level's lower boundary
const o = { id: "t", colors: ["#eee", "#aaa", "#666", "#222"], labels: ["0", "10", "20", "30", "40%"], titles: ["Under 10%", "10 to 20%", "20 to 30%", "30% or more"], keep: [2], level: 2, aria: "Lowest shown" };
for (const h of [SK.seqKeyHtml(o), sk.html(o)]) {
  assert.equal((h.match(/class="sk-c/g) || []).length, 4, "one colour cell a step");
  assert.equal((h.match(/class="sk-l/g) || []).length, 5, "one number a boundary, ends included");
  assert.equal((h.match(/<wa-slider /g) || []).length, 1, "one slider, Web Awesome's");
  assert.ok(h.indexOf("sk-e") < h.indexOf("sk-c") && h.indexOf("sk-c") < h.indexOf("<wa-slider"), "numbers, then the bar, then the slider");
  assert.deepEqual([...h.matchAll(/class="sk-l[^"]*" style="left:([\d.]+)%"/g)].map((m) => +m[1]), [0, 25, 50, 75, 100], "each number sits on its boundary");
  // Web Awesome's slider, one stop a boundary, its fill from the thumb to the top step (indicator-offset at max)
  assert.match(h, /<wa-slider class="sk-r" id="t" label="Lowest shown" min="0" max="3" step="1" value="2" indicator-offset="3" with-markers/);
  assert.equal((h.match(/class="sk-[cl][^"]*\boff\b/g) || []).length, 4, "the two steps under the level, and the two numbers under its lower boundary, are faded");
  // every boundary keeps its number now (src/seq-key.mjs, Bryan 2026-12-06), so none is marked apart as kept
  assert.match(h, /aria-valuetext="20 to 30% and up"/);
  assert.ok(!/ to \d|&lt;/.test(h.replace(/title="[^"]*"|aria-valuetext="[^"]*"/g, "")), "no range text on the bar, only on hover");
}
assert.equal(SK.seqKeyHtml(o), sk.html(o), "the server's and the browser's key are the same function");
assert.throws(() => SK.seqKeyHtml({ ...o, labels: ["0", "10", "20", "30"] }), /need 5 boundary labels/);

// the filter hides every feature under the chosen step's lower edge
const cuts = [0.1, 0.2, 0.3];
assert.equal(sk.filter("v", cuts, 0), null, "level 0 shows everything");
const keep = (f, v) => (f === null ? true : f[0] === ">=" && f[1][0] === "get" && f[1][1] === "v" && v >= f[2]);
for (let level = 1; level <= 3; level++) {
  const f = sk.filter("v", cuts, level);
  for (const v of [0, 0.05, 0.1, 0.15, 0.2, 0.29, 0.3, 0.9]) assert.equal(keep(f, v), v >= cuts[level - 1], `level ${level}: ${v}`);
}

// the mark (o.mark; the Muni dashboard's rider maps put all of SF's figure on the middle boundary): a tick through the
// bar at that boundary and its label on a row of its own above the numbers; that boundary prints no number, the others
// keep theirs, and keys without a mark are unchanged
const mk = { colors: ["#1f3a85", "#4269d0", "#6688d2", "#b0803a", "#9c5f3c", "#5a3322"], labels: ["23", "27", "31", "31.8", "33", "38", "52"], slider: false, mark: { at: 3, label: "SF avg 31.8 min" } };
for (const h of [SK.seqKeyHtml(mk), sk.html(mk)]) {
  assert.ok(h.indexOf('class="sk-m"') < h.indexOf('class="sk-e"') && h.indexOf('class="sk-e"') < h.indexOf('class="sk-c'), "the mark's row, then the numbers, then the bar");
  assert.equal((h.match(/class="sk-ml"/g) || []).length, 1, "one mark label");
  assert.match(h, /<span class="sk-ml" style="left:50%">SF avg 31\.8 min<\/span>/, "the mark's label centred on its boundary");
  assert.match(h, /<span class="sk-t" style="left:50%"><\/span>/, "the mark's tick on its boundary");
  const nums = [...h.matchAll(/class="sk-l[^"]*" style="left:([\d.]+)%">([^<]*)</g)].map((m) => [+(+m[1]).toFixed(2), m[2]]);
  assert.deepEqual(nums.map((x) => x[1]), ["23", "27", "31", "", "33", "38", "52"], "every other boundary keeps its number; the marked one prints none");
  assert.deepEqual(nums.map((x) => x[0]), [0, 16.67, 33.33, 50, 66.67, 83.33, 100], "each number on its boundary");
  assert.doesNotMatch(h, /<wa-slider/, "slider: false draws no slider");
}
assert.equal(SK.seqKeyHtml(mk), sk.html(mk), "the marked key is the same on the server and in the browser");
assert.doesNotMatch(SK.seqKeyHtml(o), /sk-m|sk-t/, "a key without a mark draws neither");
assert.ok(SK.SEQ_KEY_CSS.includes(".seq-key .sk-t") && SK.SEQ_KEY_CSS.includes(".seq-key .sk-ml"), "the mark's styles are in the component's CSS");

// both maps use the component
const muni = (await import(path.join(ROOT, "site", "src", "pages", "transportation-muni-performance.mjs"))).render();
const i = muni.indexOf('data-peak="crowd"');
const crowd = muni.slice(i, muni.indexOf("</figure>", i));
assert.match(crowd, /<div class="seq-key" style="--n:\d+" data-sk>/, "the Muni crowding map's key is the sequential key");
assert.equal((crowd.match(/class="sk-l/g) || []).length, (crowd.match(/class="sk-c/g) || []).length + 1, "with a number at every boundary");
assert.match(crowd, /<wa-slider class="sk-r" id="crowd-min"/, "with its slider");
assert.ok(muni.includes("window.seqKey = "), "the Muni page carries the component's script");
assert.match(muni, /seqKey\.filter\("v", cuts/, "the Muni map filters by the key's level");

const comfort = (await import(path.join(ROOT, "site", "src", "pages", "transportation-comfort-map.mjs"))).render();
assert.ok(comfort.includes("window.seqKey = "), "the comfort map carries the component's script");
assert.match(comfort, /<div class="seq-key" id="scale"><\/div>/, "the comfort scale is the sequential key");
assert.match(comfort, /seqKey\.render\(el, \{ id: "lvl"/, "drawn by the component");
assert.match(comfort, /labels: EDGES, titles: LABELS, level: level/, "with its boundary numbers, every one printed");
// under the key's level the comfort map draws streets in grey, under the rest, rather than dropping them
assert.match(comfort, /levelColor\("s", m, [^\n]*: colorExpr\("s", m\)\)/, "and coloured by it");
assert.ok(!/<input type="range" id="lvl"/.test(comfort), "the comfort map draws no slider of its own");
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
assert.ok(tpl.includes("__SEQ_KEY__"), "the template takes the component in its head");
// the range form (Bryan, 2026-12-14: "Give a range slider with a selector on both ends"): Web Awesome's two-thumb
// slider over every boundary, the steps outside [lo, hi) and the numbers outside lo to hi faded; the one-thumb form is
// unchanged above
const r = { id: "r", colors: o.colors, labels: o.labels, titles: o.titles, range: [1, 3], aria: "Shown" };
for (const h of [SK.seqKeyHtml(r), sk.html(r)]) {
  assert.match(h, /<wa-slider class="sk-r sk-range" id="r" label="Shown" range min="0" max="4" step="1" min-value="1" max-value="3" with-markers aria-valuetext="10 to 30"/);
  assert.equal((h.match(/<wa-slider /g) || []).length, 1, "one slider with two thumbs");
  assert.equal([...h.matchAll(/class="sk-c([^"]*)"/g)].map((m) => (/\boff\b/.test(m[1]) ? 0 : 1)).join(""), "0110", "steps 1 and 2 shown");
  assert.equal([...h.matchAll(/class="sk-l([^"]*)"/g)].map((m) => (/\boff\b/.test(m[1]) ? 0 : 1)).join(""), "01110", "numbers 1 to 3 shown");
  assert.ok(!/ value="/.test(h), "no single value");
}
assert.match(SK.seqKeyHtml({ ...r, range: [0, 4] }), /aria-valuetext="All"/);
assert.ok(!/class="sk-[cl][^"]*\boff\b/.test(SK.seqKeyHtml({ ...r, range: [0, 4] })), "the full range fades nothing");
assert.ok(!/ range /.test(SK.seqKeyHtml(o)), "the one-thumb key is not a range");
assert.ok(SK.SEQ_KEY_CSS.includes(".seq-key .sk-r.sk-range { width: 100%; }"), "the range slider spans every boundary");

console.log("seq-key-test: ok");
