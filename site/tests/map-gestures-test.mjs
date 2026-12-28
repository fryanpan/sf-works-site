#!/usr/bin/env node
// Tests which gestures sfMap.create asks MapLibre for: on a page that scrolls past the map (an article, a scroll story,
// an embed) the wheel and one finger scroll the page; on a tool page (<body data-map-tool>) the wheel zooms the map
// (Bryan, 2026-12-06: "Why doesn't the mouse wheel zoom the map?"); and in a frame a board doc draws (cw-embed=1)
// one finger moves the map, where the board's own "Tap to interact" already guards the scroll. The board's staging
// app shows a whole page in a cw-frame=1 frame, which is the page as the site serves it. A tool page here is one whose
// map fills the viewport; a tool that scrolls past its map keeps the guard.
// Then that each full-screen tool page carries the mark and every page that scrolls past its map does not.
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

// The pages. Plain wheel zoom only where the map fills the viewport and the page doesn't scroll past it; a page
// that scrolls past its map keeps Ctrl or Cmd for the wheel, as Google's own rule for embedded maps does.
const TOOL = /<\/head>\s*<body[^>]*\sdata-map-tool[\s=>]/;
const mod = (m) => import(pathToFileURL(path.join(SITE, "src/pages", m + ".mjs")).href);
const fullScreen = ["transportation-street-safety", "transportation-comfort-map", "transportation-convenience-map",
  "transportation-side-street-traffic"];
for (const t of fullScreen) assert.match(await (await mod(t)).render(), TOOL, `${t}: the map fills the viewport, so the wheel zooms it`);
const scrolling = ["transportation-street-roles", "transportation-muni-lines", "transportation-muni-area-planner",
  "transportation-muni-optimizer", "transportation-projects", "embed-street-safety", "transportation-community-plans",
  "daily-trips", "neighborhood-travel"];
for (const a of scrolling) {
  const html = await (await mod(a)).render();
  assert.ok(typeof html === "string" && html.includes("<body"), `${a} renders a page`);
  assert.doesNotMatch(html, TOOL, `${a}: the page scrolls past its map, so the wheel keeps its Ctrl or Cmd guard`);
}
// every Muni line page and every bike project page scrolls past its map too
const subPages = [];
for (const m of ["transportation-muni-line", "transportation-projects"]) {
  const ps = (await (await mod(m)).pages()).filter((p) => /\.html$/.test(p.file) && typeof p.html === "string" && p.html.includes("<body"));
  assert.ok(ps.length > 0, `${m}: its pages render`);
  for (const p of ps) assert.doesNotMatch(p.html, TOOL, `${p.path}: the page scrolls past its map, so the wheel keeps its guard`);
  subPages.push(...ps);
}
console.log(`map-gestures-test: ${cases.length} option cases and ${fullScreen.length + scrolling.length + subPages.length} pages pass`);

// In a board doc's frame the plain mouse wheel scrolls the doc, not the map; Ctrl or Cmd with the wheel (and a trackpad
// pinch, which sends Ctrl) still zooms (Bryan, 2026-12-07, on the Rush-Hour Traffic map in Part 1: "Scroll is a bit
// broken when I try to scroll inside the map?"). The frame is as tall as its page, so a wheel the map took never
// reached the doc.
{
  const listeners = [];
  const el = () => ({ className: "", innerHTML: "", classList: { add() {} }, firstChild: { addEventListener() {} }, remove() {},
    addEventListener(type, fn, cap) { listeners.push({ type, fn, cap }); } });
  class Map {
    constructor() { this.touchZoomRotate = { disableRotation() {} }; this.keyboard = { disableRotation() {} }; }
    once() {} on() {} addControl() {} remove() {} fitBounds() {}
  }
  const maplibregl = { Map, NavigationControl: class {}, supported: () => true };
  const win = { maplibregl, console: { warn() {}, info() {} } };
  const mk = (search) => {
    listeners.length = 0;
    const ctx = { window: win, maplibregl, location: { search },
      document: { querySelector: () => null, documentElement: {}, createElement: el, body: { hasAttribute: () => false } },
      getComputedStyle: () => ({ getPropertyValue: () => "" }), fetch: () => new Promise(() => {}), setTimeout, clearTimeout, console: win.console };
    vm.runInNewContext(BROWSER, ctx);
    win.sfMap.create(el(), { bounds: [[-122.52, 37.7], [-122.35, 37.84]] });
    return listeners.filter((l) => l.type === "wheel" && l.cap);
  };
  const wheel = (mods) => { const e = { ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, stopped: false, prevented: false,
    stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } }; return e; };
  const ls = mk("?cw-frame=1&cw-embed=1");
  assert.equal(ls.length, 1, "a board doc frame guards the wheel");
  const plain = wheel({}); ls[0].fn(plain);
  assert.ok(plain.stopped && !plain.prevented, "a plain wheel goes past the map to the doc");
  const zoom = wheel({ ctrl: true }); ls[0].fn(zoom);
  assert.ok(!zoom.stopped, "Ctrl with the wheel still zooms the map");
  const cmd = wheel({ meta: true }); ls[0].fn(cmd);
  assert.ok(!cmd.stopped, "Cmd with the wheel still zooms the map");
  assert.equal(mk("?cw-frame=1").length, 0, "the board's staging app frame keeps the tool page's wheel zoom");
  console.log("ok board doc frame: plain wheel scrolls the doc, Ctrl or Cmd zooms");
}

// A committed embed inlines its own copy of the BROWSER code, so a change to the wheel guard has to reach each copy.
// Every embed that carries the board-frame guard (gated()) also carries the wheel listener.
{
  const fs = await import("node:fs");
  const dir = path.join(SITE, "data/embeds");
  const stale = fs.readdirSync(dir).filter((f) => f.endsWith(".html")).filter((f) => {
    const html = fs.readFileSync(path.join(dir, f), "utf8");
    return /function gated\(/.test(html) && /el\.sfGL = map/.test(html) && !/addEventListener\("wheel"/.test(html);
  });
  assert.deepEqual(stale, [], `embeds with the board-frame guard but no wheel guard: ${stale.join(", ")}`);
  console.log("ok every embed with the board-frame guard carries the wheel guard");
}
// Committed pages also carry their own MapLibre address and hash. Each must be the pinned copy, because versions before
// 5.24.1 let attribution text run scripts (GHSA-jrc7-96c5-q579).
{
  const fs = await import("node:fs");
  const { CDN, JS_SRI } = await import(pathToFileURL(path.join(SITE, "src/maplibre.mjs")).href);
  const [a, b, c] = CDN.match(/@(\d+)\.(\d+)\.(\d+)\//).slice(1).map(Number);
  assert.ok(a * 1e6 + b * 1e3 + c >= 5024001, `MapLibre ${a}.${b}.${c} is older than the patched 5.24.1`);
  const list = (d, ext) => fs.readdirSync(path.join(SITE, d)).filter((f) => f.endsWith(ext)).map((f) => `${d}/${f}`);
  const files = [...list("data/embeds", ".html"), "data/through-streets/page.html", ...list("export/sf-bike-network/blocks", ".js")];
  let seen = 0;
  for (const f of files) {
    const text = fs.readFileSync(path.join(SITE, f), "utf8"), urls = text.match(/https:\/\/unpkg\.com\/maplibre-gl@[^/"]+\/dist/g) || [];
    if (!urls.length) continue;
    seen++;
    assert.deepEqual(urls.filter((u) => u !== CDN), [], `${f} loads another MapLibre than ${CDN}`);
    if (text.includes(`${CDN}/maplibre-gl.js`)) assert.ok(text.includes(JS_SRI), `${f} loads the pinned MapLibre with another hash`);
  }
  assert.ok(seen >= 12, `expected at least 12 committed pages that load MapLibre, found ${seen}`);
  console.log(`ok ${seen} committed pages load the pinned MapLibre`);
}
