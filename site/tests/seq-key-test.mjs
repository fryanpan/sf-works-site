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
  assert.equal((h.match(/<input type="range"/g) || []).length, 1, "one slider");
  assert.ok(h.indexOf("sk-e") < h.indexOf("sk-c") && h.indexOf("sk-c") < h.indexOf("<input"), "numbers, then the bar, then the slider");
  assert.deepEqual([...h.matchAll(/class="sk-l[^"]*" style="left:([\d.]+)%"/g)].map((m) => +m[1]), [0, 25, 50, 75, 100], "each number sits on its boundary");
  // the slider carries its fill position as --p, so its track can colour the part at or over the level
  assert.match(h, /<input type="range" class="sk-r" id="t" aria-label="Lowest shown" style="--p:[\d.]+%" min="0" max="3" step="1" value="2"/);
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

// both maps use the component
const muni = (await import(path.join(ROOT, "site", "src", "pages", "transportation-muni-performance.mjs"))).render();
const i = muni.indexOf('data-peak="crowd"');
const crowd = muni.slice(i, muni.indexOf("</figure>", i));
assert.match(crowd, /<div class="seq-key" style="--n:\d+" data-sk>/, "the Muni crowding map's key is the sequential key");
assert.equal((crowd.match(/class="sk-l/g) || []).length, (crowd.match(/class="sk-c/g) || []).length + 1, "with a number at every boundary");
assert.match(crowd, /<input type="range" class="sk-r" id="crowd-min"/, "with its slider");
assert.ok(muni.includes("window.seqKey = "), "the Muni page carries the component's script");
assert.match(muni, /seqKey\.filter\("v", cuts/, "the Muni map filters by the key's level");

const comfort = (await import(path.join(ROOT, "site", "src", "pages", "transportation-comfort-map.mjs"))).render();
assert.ok(comfort.includes("window.seqKey = "), "the comfort map carries the component's script");
assert.match(comfort, /<div class="seq-key" id="scale"><\/div>/, "the comfort scale is the sequential key");
assert.match(comfort, /seqKey\.render\(el, \{ id: "lvl"/, "drawn by the component");
assert.match(comfort, /labels: EDGES, titles: LABELS, level: level/, "with its boundary numbers, every one printed");
// under the key's level the comfort map draws streets and corners in grey, under the rest, rather than dropping them
assert.match(comfort, /levelColor\("s", m, colorExpr\("s", m\)\)/, "and coloured by it");
assert.ok(!/<input type="range" id="lvl"/.test(comfort), "the comfort map draws no slider of its own");
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
assert.ok(tpl.includes("__SEQ_KEY__"), "the template takes the component in its head");
console.log("seq-key-test: ok");
