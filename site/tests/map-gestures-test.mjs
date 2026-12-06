#!/usr/bin/env node
// Tests which gestures sfMap.create asks MapLibre for: on a page that scrolls past the map (an article, a scroll story,
// an embed) the wheel and one finger scroll the page; on a tool page (<body data-map-tool>) the wheel zooms the map
// (Bryan, 2026-12-06: "Why doesn't the mouse wheel zoom the map?"); and in a frame a board doc draws (cw-embed=1)
// one finger moves the map, where the board's own "Tap to interact" already guards the scroll. The board's staging
// app shows a whole page in a cw-frame=1 frame, which is the page as the site serves it.
// Then that each tool page's HTML carries the mark and the article pages don't.
//
//   node site/tests/map-gestures-test.mjs
import assert from "node:assert/strict";
import vm from "node:vm";
import { pathToFileURL } from "node:url";
import path from "node:path";

import { SITE } from "../scripts/lib/repo.mjs";
const { BROWSER } = await import(pathToFileURL(path.join(SITE, "src/maplibre.mjs")).href);

/** The options sfMap.create hands MapLibre on a page at this query string. */
function optionsAt(search, opts = {}, tool = false) {
  let seen = null;
  const el = () => ({ className: "", innerHTML: "", classList: { add() {} }, firstChild: { addEventListener() {} }, remove() {} });
  class Map {
    constructor(o) { seen = o; this.touchZoomRotate = { disableRotation() {} }; this.keyboard = { disableRotation() {} }; }
    once() {} on() {} addControl() {} remove() {} fitBounds() {}
  }
  const maplibregl = { Map, NavigationControl: class {}, supported: () => true };
  const win = { maplibregl, console: { warn() {}, info() {} } };
  const ctx = {
    window: win, maplibregl, location: { search },
    document: { querySelector: () => null, documentElement: {}, createElement: el, body: { hasAttribute: (a) => tool && a === "data-map-tool" } },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    fetch: () => new Promise(() => {}), setTimeout, clearTimeout, console: win.console,
  };
  vm.runInNewContext(BROWSER, ctx);
  win.sfMap.create(el(), { bounds: [[-122.52, 37.7], [-122.35, 37.84]], ...opts });
  assert.ok(seen, "sfMap.create made a map");
  return seen;
}

const cases = [
  [optionsAt(""), true, "on an article one finger and the wheel scroll the page"],
  [optionsAt("?block=x"), true, "another query leaves that alone"],
  [optionsAt("?cw-embed=10"), true, "only cw-embed=1 is the board's mark"],
  [optionsAt("", { cooperative: false }), false, "a page may still turn it off"],
  [optionsAt("?cw-frame=1&cw-embed=1"), false, "in a board doc's frame one finger moves the map"],
  [optionsAt("?cw-embed=1&block=x", { cooperative: true }), false, "and a page asking for it does not bring the doc scroll back"],
  [optionsAt("", {}, true), false, "on a tool page the wheel zooms the map"],
  [optionsAt("?cw-frame=1", {}, true), false, "and in the board staging app's frame, which shows the whole tool page"],
  [optionsAt("", { cooperative: true }, true), true, "a scroll story or an embed on a tool's path keeps the guard"],
  [optionsAt("?cw-frame=1", { cooperative: true }), true, "an embed in the staging app's frame keeps the guard"],
];
for (const [o, want, why] of cases) assert.equal(o.cooperativeGestures, want, why);

// The pages: every full-screen tool marks its <body>; an article, a story and an embed don't.
const TOOL = /<\/head>\s*<body[^>]*\sdata-map-tool[\s=>]/;
const render = async (mod, fn = "render") => (await import(pathToFileURL(path.join(SITE, "src/pages", mod + ".mjs")).href))[fn]();
const tools = ["transportation-street-safety", "transportation-comfort-map", "transportation-convenience-map",
  "transportation-side-street-traffic", "transportation-street-roles", "transportation-muni-lines",
  "transportation-muni-area-planner", "transportation-muni-optimizer", "transportation-projects"];
for (const t of tools) assert.match(await render(t), TOOL, `${t} is a tool page, so the wheel zooms its map`);
const lineMod = await import(pathToFileURL(path.join(SITE, "src/pages/transportation-muni-line.mjs")).href);
const linePages = (await lineMod.pages()).filter((p) => /\.html$/.test(p.file) && typeof p.html === "string");
assert.ok(linePages.length > 0, "the Muni line pages render");
for (const p of linePages) assert.match(p.html, TOOL, `${p.path} is a tool page`);
const articles = ["embed-street-safety", "transportation-community-plans", "daily-trips", "neighborhood-travel"];
for (const a of articles) {
  const html = await render(a);
  assert.ok(typeof html === "string" && html.includes("<body"), `${a} renders a page`);
  assert.doesNotMatch(html, TOOL, `${a} sits in a scrolling page, so its map keeps the wheel guard`);
}
console.log(`map-gestures-test: ${cases.length} option cases and ${tools.length + linePages.length + articles.length} pages pass`);
