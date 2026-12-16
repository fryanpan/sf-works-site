#!/usr/bin/env node
// Every stepped legend on a map is the site's range key (src/seq-key.mjs), never a key of its own. Bryan, 2026-12-13,
// on the side-street traffic map's legend checkboxes: "Not standard design. Please follow standard design and encode it
// into a shared component that we always use." Checks that the traffic map, its scroll story, the comfort map and the
// Muni crowding map each draw their stepped legend with seq-key, and that the traffic map's legend has no checkboxes.
//
//   node site/tests/legend-standard-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const SK = await import(path.join(ROOT, "site/src/seq-key.mjs"));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// The traffic map: the legend is the range key with its slider as the range filter, wired through window.seqKey.
for (const f of ["site/data/side-street-traffic/page.html", "site/data/embeds/side-street-traffic.html"]) {
  const t = read(f);
  const legend = t.slice(t.indexOf('id="acc-legend"'), t.indexOf("</details>", t.indexOf('id="acc-legend"')));
  ok(/<div class="seq-key" style="--n:\d+" id="kv">/.test(legend), `${f}: the legend isn't the range key`);
  ok(/<wa-slider class="sk-r"/.test(legend), `${f}: the legend's range filter isn't the key's slider`);
  ok(!/type="checkbox"/.test(legend), `${f}: the legend has checkboxes`);
  ok(/seqKey\.render\(\$\("#kv"\)/.test(t), `${f}: the key isn't wired through window.seqKey`);
}
// The traffic story's key: the range key without a slider.
{
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(SK.SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
  vm.runInContext(read("site/src/traffic-map/map.js"), ctx);
  const TM = ctx.window.TrafficMap;
  for (const focus of [undefined, "busy", "busy4"]) {
    const h = TM.keyHtml({ ...TM.DEFAULTS, focus });
    ok(/class="seq-key/.test(h) && /class="sk-c/.test(h) && !/<input|<wa-slider/.test(h), `story key (${focus || "all"}) isn't the slider-less range key`);
    ok(!/tm-ramp/.test(h), "the story key still draws its own ramp");
  }
}
// The comfort map and the Muni crowding map.
{
  const comfort = read("site/src/pages/transportation-comfort-map.mjs") + read("tools/travel/comfort-map.html");
  ok(/SEQ_KEY_HEAD/.test(comfort) && /seqKey\.render/.test(comfort), "the comfort map's scale isn't the range key");
  const muni = read("site/src/muni-peak-maps.mjs");
  ok(/seqKeyHtml\(/.test(muni) && /seqKey\.bind\(/.test(muni), "the Muni crowding map's key isn't the range key");
}
// The convenience map's share scale (Bryan, 2026-12-13, on it: "Legend is broken. Please fix"): the range key without
// a slider, and the page carries the key's styles and script, or the bar draws nothing and its numbers run together.
{
  for (const f of ["tools/travel/convenience-map-core.js", "site/data/convenience-map/page.html"]) {
    const t = read(f);
    const at = t.indexOf("C.scaleHTML = function");
    const fn = t.slice(at, t.indexOf("};", at));
    // C.scaleOpts(range) draws the slider only for the full map's range (Bryan, 2026-12-14: "Give a range slider with a
    // selector on both ends"); called with no range, as the stories do, the key has none
    const oa = t.indexOf("C.scaleOpts = function"), opts = t.slice(oa, t.indexOf("};", oa));
    ok(/seqKey\.html\(C\.scaleOpts\(range\)\)/.test(fn) && /slider: !!range/.test(opts), `${f}: the share scale isn't the range key, slider-less without a range`);
    ok(!/class="sbar"|class="sticks"/.test(t), `${f}: the share scale still draws its own bar`);
  }
  ok(!/\.sbar|\.sticks/.test(read("tools/travel/convenience-map-core.css")), "the convenience core still styles its own scale bar");
  const conv = await import(path.join(ROOT, "site/src/pages/transportation-convenience-map.mjs"));
  const html = await conv.render();
  const head = html.slice(0, html.indexOf("</head>"));
  ok(head.includes(".seq-key {") && head.includes("window.seqKey"), "the convenience map's page lacks the range key's styles or script");
}
console.log(`legend-standard-test: ${n} passed`);
