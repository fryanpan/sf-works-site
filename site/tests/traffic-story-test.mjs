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
  for (const c of TM.colours.HEAT) assert.ok(page.includes(c), `heat colour ${c} is the full map's`);
});

test("every step names only states the component knows, and its streets are on the map", () => {
  const known = new Set(Object.keys(TM.DEFAULTS));
  for (const s of steps) {
    for (const k of Object.keys(s.state)) assert.ok(known.has(k), `unknown state key ${k}`);
    if (s.state.view) assert.ok(["residential", "counted"].includes(s.state.view));
    if (s.state.focus) assert.equal(s.state.focus, "busy");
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

test("most of Laguna St's busy blocks take SF-CHAMP's figure, as step 2 says", () => {
  const f = figures();
  assert.match(md, /Laguna St is busy for \{\{ map\.over_on_laguna_st \}\} blocks, most of them on SF-CHAMP's figures/);
  assert.ok(2 * f.champ_on_laguna_st > f.over_on_laguna_st, `${f.champ_on_laguna_st} of ${f.over_on_laguna_st}`);
});

test("the marked steps name a mark the map draws, and their counts are the summary's", () => {
  const marks = steps.map((s) => s.state.mark).filter(Boolean);
  assert.deepEqual(marks.sort(), ["hurt", "request"]);
  for (const m of marks) assert.ok(TM.MARKS[m], m);
  const f = figures();   // throws if the marked blocks differ from meta.json's counts
  assert.match(md, /\{\{ map\.residential_over_with_injury \}\} busy blocks had someone hurt mid-block/);
  assert.ok(f.residential_over_with_injury < f.residential_over / 2, "only a minority hurt mid-block");
});

test("every key label is five words or fewer", () => {
  const h = TM.keyHtml({ ...TM.DEFAULTS, requests: true, injuries: true, street: "Laguna St" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy", mark: "hurt" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy", mark: "request" });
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
  for (const w of ["Rush-hour cars a minute", "Built", "Accepted, not built", "Not yet reviewed", "People hurt since 2021"]) assert.ok(h.includes(w), w);
  assert.ok(!TM.keyHtml(TM.DEFAULTS).includes("Built"), "no request key while requests are off");
});

console.log(`traffic-story-test: ${n} passed`);
