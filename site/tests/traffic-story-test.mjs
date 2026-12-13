#!/usr/bin/env node
// Tests for the Rush-Hour Traffic map's story block (site/src/traffic-map/): the story component draws in the full
// map's colours, every step of the draft story names only states the component knows, the streets a step highlights
// exist, the figures its text prints come from the map's data, and the claims the text makes about those figures
// ("more than any other side street") still hold for the data on disk.
//
//   node site/tests/traffic-story-test.mjs        # exits 1 on the first failure
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

import { ROOT } from "../scripts/lib/repo.mjs";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok ${n} ${name}`); };

const ctx = { window: {} };
vm.createContext(ctx);
// the key is the site's sequential key (src/seq-key.mjs), whose script a page with the map loads first
vm.runInContext((await import(path.join(ROOT, "site/src/seq-key.mjs"))).SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "site/src/traffic-map/map.js"), "utf8"), ctx);
const TM = ctx.window.TrafficMap;
const page = fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/page.html"), "utf8");
const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/data.json"), "utf8"));
const { parseSteps, mapStories, storyAssets } = await import(path.join(ROOT, "site/src/safety-map/story.mjs"));
const { figures } = await import(path.join(ROOT, "site/src/traffic-map/story.mjs"));
const STORY = path.join(ROOT, "site/content/transportation/side-street-traffic/story.md");
const md = fs.readFileSync(STORY, "utf8");
const inner = md.slice(md.indexOf('<MapStory map="traffic">'), md.indexOf("</MapStory>"));
const steps = parseSteps(inner, "story.md");

test("the story map draws in the full map's colours", () => {
  const arr = (name) => JSON.parse(page.match(new RegExp(`var ${name} = (\\[[^\\]]*\\])`))[1]);
  assert.deepEqual([...TM.colours.VC], arr("VC"));
  assert.deepEqual([...TM.colours.RC], arr("RC"));
  assert.equal(TM.colours.GREY, page.match(/var GREY = "([^"]+)"/)[1]);
});

test("every step names only states the component knows, and its streets are on the map", () => {
  const known = new Set(Object.keys(TM.DEFAULTS));
  for (const s of steps) {
    for (const k of Object.keys(s.state)) assert.ok(known.has(k), `unknown state key ${k}`);
    if (s.state.view) assert.ok(["residential", "counted"].includes(s.state.view));
    if (s.state.focus) assert.ok(["busy", "busy4"].includes(s.state.focus), `unknown focus ${s.state.focus}`);
    if (s.state.street) assert.ok(D.names.includes(s.state.street), `${s.state.street} is not a street on the map`);
    if (s.state.camera) assert.equal(s.state.camera.center.length, 2);
  }
  assert.ok(steps.length >= 4 && steps.length <= 7, `${steps.length} steps`);
  assert.match(steps.at(-1).md, /\]\(\/transportation\/side-street-traffic\/\)/, "the last step links to the full map");
});

test("the busy-block count the text prints is the full map's own", () => {
  const f = figures();
  const M = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/meta.json"), "utf8"));
  assert.equal(f.residential_over, M.residential.over);
  assert.equal(f.residential_over, D.fig.over, "the full map's headline");
});

test("step 2 prints how many of Laguna St's busy blocks take SF-CHAMP's figure, rather than calling it most", () => {
  const f = figures();
  assert.match(md, /Laguna St is busy for \{\{ map\.over_on_laguna_st \}\} blocks, \{\{ map\.champ_on_laguna_st \}\} of them on SF-CHAMP's figures/);
  assert.ok(f.champ_on_laguna_st <= f.over_on_laguna_st);
});

test("the over-4 step fades the blocks at 4 a minute or under, so its map shows the blocks its sentence counts", () => {
  // UX review, 2026-12-06: step 2 said "over 4 cars a minute" while its map drew the 2 to 4 class at full strength.
  const s2 = steps.find((s) => /residential_over_4/.test(s.md));
  assert.equal(s2.state.focus, "busy4");
  // The key fades the classes under 4 a minute, as the map does (the sequential key, src/seq-key.mjs).
  const key = TM.keyHtml({ ...TM.DEFAULTS, focus: "busy4" }, D);
  assert.deepEqual([...key.matchAll(/class="sk-c([^"]*)"/g)].map((m) => /\boff\b/.test(m[1])), [true, true, true, false, false], key);
  // The blocks the map keeps at full strength in busy4 are the ones the sentence counts (class 3 and up).
  const own = D.p.filter((p) => p[0] >= 0 && p[2] !== 4);
  assert.equal(own.filter((p) => p[0] >= 3).length, figures().residential_over_4);
});

test("each count reads against its base: blocks with a figure, blocks with none, and the quieter blocks", () => {
  // Pipeline review, 2026-12-06: 1,291 had no denominator, and "only 221" had no rate on quieter blocks beside it.
  const f = figures();
  assert.equal(f.residential_no_figure + f.residential_with_figure, f.residential_blocks);
  assert.match(md, /\{\{ map\.residential_over \}\} of the \{\{ map\.residential_with_figure \}\} residential blocks we have a figure for/);
  assert.match(md, /\{\{ map\.residential_no_figure \}\} residential blocks have no figure yet/);
  assert.match(md, /\{\{ map\.residential_under_injury_pct \}\}% of quieter blocks/);
  assert.match(md, /\{\{ map\.residential_under_request_pct \}\}% of quieter blocks/);
  assert.match(md, /\{\{ map\.residential_over_request_status_built \}\} of them already built/);
  // The words the title, summary and closing step use about these figures.
  const title = md.match(/^title: "(.*)"$/m)[1], summary = md.match(/^summary: "(.*)"$/m)[1];
  assert.match(title, /More Than 1,000/);
  assert.ok(f.residential_over > 1000, "the title says more than 1,000 busy blocks");
  assert.match(summary, /fewer than 1 in 5/);
  assert.match(steps.at(-1).md, /each find fewer than 1 in 5 busy blocks/);
  assert.ok(f.residential_over_with_injury < f.residential_over / 5 && f.residential_over_with_request < f.residential_over / 5, "crash reports or requests now find 1 in 5 busy blocks or more");
  assert.ok(f.injuries_corner_pct > 50, "the reports no longer put most injuries at a corner");
});

test("the marked steps name a mark the map draws, and their counts are the summary's", () => {
  const marks = steps.map((s) => s.state.mark).filter(Boolean);
  assert.deepEqual(marks.sort(), ["hurt", "request"]);
  for (const m of marks) assert.ok(TM.MARKS[m], m);
  const f = figures();   // throws if the marked blocks differ from meta.json's counts
  assert.match(md, /\{\{ map\.residential_over_with_injury \}\} busy blocks \(\{\{ map\.residential_over_injury_pct \}\}%\) had someone hurt mid-block/);
  assert.ok(f.residential_over_with_injury < f.residential_over / 2, "only a minority hurt mid-block");
});

test("every key label is five words or fewer", () => {
  const h = TM.keyHtml({ ...TM.DEFAULTS, requests: true, injuries: true, street: "Laguna St" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy", mark: "hurt" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy", mark: "request" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy4", street: "Laguna St" });
  for (const t of h.replace(/<[^>]+>/g, "\n").split("\n").map((x) => x.trim()).filter(Boolean)) assert.ok(t.split(/\s+/).length <= 5, t);
});

test("the page builds one traffic map, with the shared layout and its own scripts", () => {
  const { text, stories, maps } = mapStories(md, "story.md");
  assert.equal(stories, 1);
  assert.deepEqual(maps, ["traffic"]);
  assert.equal(text.split('class="tm-map"').length - 1, 1);
  assert.ok(!/\{\{\s*map\./.test(text), "every figure filled");
  const a = storyAssets(maps);
  assert.ok(a.scripts.includes("TrafficMap") && a.scripts.includes("scrollama"));
  assert.ok(!a.scripts.includes("SafetyMap.create"), "a traffic story carries no Street Safety map");
  assert.ok(a.head.includes(".sm-story-steps"));
});

test("the key names every layer a step turns on", () => {
  const h = TM.keyHtml({ ...TM.DEFAULTS, requests: true, injuries: true });
  for (const w of ["Rush-hour cars a minute", "Built", "Accepted, not built", "Not yet reviewed"]) assert.ok(h.includes(w), w);
  assert.ok(!TM.keyHtml(TM.DEFAULTS).includes("Built"), "no request key while requests are off");
});

console.log(`traffic-story-test: ${n} passed`);
