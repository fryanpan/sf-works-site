#!/usr/bin/env node
// Tests the legends in the white paper's Part 1.4, Walking & Biking Comfort
// (content/transportation/safer-streets-whitepaper/part-1/comfort.mdx). Bryan, 2026-12-12: "make the Average wait time
// per day a standard range legend with sequential categorical colors. The current legend is hard to read. Please make
// sure all legends comply with this". The standard is the site's sequential key, src/seq-key.mjs: a number at every
// boundary between colour steps, ends included (N + 1 numbers for N cells), over one bar of adjoining cells, with no
// slider in a scroll story.
//
// The comfort map's story mode (tools/travel/comfort-map.html, storyKey()) draws the key for each step the article
// uses: biking % comfortable (steps 6 and 7, the second at min=70) and cars a minute (step 4, the traffic view). Both
// must be the seq-key. The walking key (steps 1 to 5) names six letter grades, A to F, one per cell: ordered classes
// with no numbers at their boundaries, so it keeps its letters and is checked only to still be one bar of six cells.
// The bike-comfort-types embed is a bar chart whose bars print their own figure, and has no legend.
//
//   node site/tests/legends-comfort-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const SK = await import(path.join(ROOT, "site", "src", "seq-key.mjs"));
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");

// cut a top-level declaration out of the template's script: from its first line to the closing line at its indent
function cut(start) {
  const i = tpl.indexOf(start);
  assert.ok(i >= 0, `the template still has ${start}`);
  const line = tpl.lastIndexOf("\n", i) + 1, indent = tpl.slice(line, i);
  if (/;\s*$/.test(tpl.slice(i, tpl.indexOf("\n", i)))) return tpl.slice(i, tpl.indexOf("\n", i));   // one line
  const end = tpl.indexOf("\n" + indent + "}", i);
  return tpl.slice(i, tpl.indexOf("\n", end + 1));
}

// a fake element: innerHTML, plus what seqKey.fit reads
function elem() {
  return { innerHTML: "", classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} },
    querySelectorAll: () => [], querySelector: () => null, getBoundingClientRect: () => ({ left: 0, right: 0 }) };
}

function storyKeyHtml(state) {
  const skey = elem();
  const ctx = {
    window: {}, ResizeObserver: undefined,
    document: { getElementById: (id) => (id === "skey" ? skey : id.startsWith("cx-") ? { checked: (state.ctx || []).includes(id.slice(3)) } : null),
      createElement: () => elem() },
    injuryLayer: { swatch: "#000" },
  };
  vm.createContext(ctx);
  vm.runInContext(SK.SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
  ctx.seqKey = ctx.window.seqKey;
  const src = [
    cut("var SCALES = {"),
    cut("var BREAKS = SCALES.bike.BREAKS"),
    cut("function useScale(m)"),
    cut("var GRADES = "),
    cut("var CUT_GREY = "),
    cut("function fmt(n)"),
    cut("function esc(s)"),
    cut("function perMin(vph)"),
    cut("var TRAFFIC_BREAKS = "),
    cut("var TRAFFIC_COLORS = "),
    cut("var FAC_C = "),
    cut("var CTX = ["),
    `var mode = ${JSON.stringify(state.mode)}, topLay = ${JSON.stringify(state.top || "comfort")}, level = ${state.level || 0};`,
    `var D = { b: { vph: [0, 120, 900, 5050] } };`,
    "useScale(mode);",
    tpl.includes("function storyTrafficLabels(") ? cut("function storyTrafficLabels(") : "",
    cut("function storyKey()"),
    "storyKey();",
  ].join("\n");
  vm.runInContext(src, ctx);
  return skey.innerHTML;
}

// lightness (CIE L*) of a #rrggbb colour
function lightness(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}
const monotonic = (xs, dir) => xs.every((x, i) => i === 0 || (dir > 0 ? x > xs[i - 1] : x < xs[i - 1]));

// the seq-key's parts in a key's HTML
function parts(h) {
  assert.match(h, /<div class="seq-key" style="--n:\d+">/, "the key is the site's sequential key");
  const cells = [...h.matchAll(/<span class="sk-c[^"]*" style="background:(#[0-9a-f]{6})"/gi)].map((m) => m[1]);
  const labels = [...h.matchAll(/<span class="sk-l[^"]*" style="left:[\d.]+%">([^<]*)<\/span>/g)].map((m) => m[1]);
  const offCells = (h.match(/class="sk-c[^"]*\boff\b/g) || []).length;
  assert.ok(!/<input/.test(h), "no slider in the story's key: a scroll story takes no controls");
  assert.ok(!/skey-r/.test(h), "the old one-swatch-a-class key is gone");
  assert.equal(labels.length, cells.length + 1, `a number at every boundary, ends included (${cells.length} cells, ${labels.length} numbers)`);
  labels.forEach((l, k) => assert.match(l, /^\d[\d.,]*$/, `boundary ${k} has a number (${JSON.stringify(l)})`));
  const nums = labels.map((l) => +l.replace(/,/g, ""));
  assert.ok(monotonic(nums, 1), `the boundary numbers rise left to right (${labels.join(" ")})`);
  return { cells, labels, offCells };
}

// Step 4: the traffic view, cars a minute on ColorBrewer's Blues. One sequential ramp: lightness falls as traffic rises.
{
  const h = storyKeyHtml({ mode: "walk", top: "traffic" });
  assert.match(h, /Cars a minute/);
  const { cells, labels, offCells } = parts(h);
  assert.equal(cells.length, 7);
  assert.ok(monotonic(cells.map(lightness), -1), "cars a minute: lightness falls step by step");
  assert.equal(labels[0], "0");
  assert.equal(labels[labels.length - 1], "84", "the top end is the busiest block's cars a minute (5,050 an hour)");
  assert.equal(offCells, 0);
}

// Steps 6 and 7: biking % comfortable on PuOr, diverging at 70% (Bryan, 2026-12-06). Lightness rises from the bottom to
// the 70% line on the orange arm and falls from there on the purple arm, so each side reads its distance from 70%.
for (const level of [0, 6]) {
  const h = storyKeyHtml({ mode: "bike", level });
  assert.match(h, /Biking: % comfortable/);
  const { cells, labels, offCells } = parts(h);
  assert.deepEqual(labels, ["0", "20", "30", "40", "50", "60", "70", "80", "100"]);
  const L = cells.map(lightness), mid = labels.indexOf("70");
  assert.ok(monotonic(L.slice(0, mid), 1), "under 70%: lightness rises toward the 70% line");
  assert.ok(monotonic(L.slice(mid), -1), "70% and over: lightness falls away from it");
  assert.equal(offCells, level, level ? "min=70 fades the six classes under 70%" : "no class faded");
}

// Steps 1 to 5: walking, six letter grades in one bar, A first (Bryan, 2026-12-08: a diverging scale with its middle at B,
// kept in order A to F). Letters name classes, not boundaries, so this key keeps one letter a cell.
{
  const h = storyKeyHtml({ mode: "walk", ctx: ["hin"] });
  assert.match(h, /Walking: grade A \(calmest\) to F \(highest stress\)/);
  const letters = [...h.matchAll(/>([A-F])<\/i>/g)].map((m) => m[1]);
  assert.deepEqual(letters, ["A", "B", "C", "D", "E", "F"], "one grade a cell, A to F");
  assert.match(h, /High Injury Network, 2024/, "a context layer keeps its own small item beside the bar");
}

// The bike-comfort-types embed: shade repeats each bar's length and every bar prints its share, so it carries no legend.
{
  const emb = fs.readFileSync(path.join(ROOT, "site", "data", "embeds", "bike-comfort-types.html"), "utf8");
  assert.ok(!/legend/i.test(emb.replace(/<!--[\s\S]*?-->/g, "")), "the bike comfort chart draws no legend");
  assert.match(emb, /Plot\.text\(DATA, \{y: "k", x: "v", text: d => d\.v \+ "%"/, "each bar prints its own share");
}

assert.equal(fs.readFileSync(path.join(ROOT, "site", "data", "comfort-map", "page.html"), "utf8"), tpl, "the site's comfort page.html is the generator's template");
console.log("legends-comfort-test: ok");
