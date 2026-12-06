// The map pages in a real browser, as a reader uses them: Chromium at a laptop's width with a mouse, and WebKit as an
// iPhone with taps (the board's mock frame on Bryan's phone is Safari, and a tap takes a different path through
// MapLibre than a click). Asked for on 2026-12-05 after the convenience map's route view shipped three regressions
// that no check could see: convenience-map-test.mjs tests the core logic and the data, never the page.
//
//   - Convenience map, route view (the page with its route files, tests/fixtures/convenience-map-routes/: two blocks'
//     files from a real build, 0303013002 and 0154011007): for every trip type, pick it from the Trip menu, tap a
//     block, and check that the block is outlined, that the trip's destinations draw (the place, or a spread trip's
//     circles), and that each mode row the panel offers draws its route when tapped, the Car row among them. A page
//     whose route files are from another build says so instead of drawing nothing.
//     The view runs twice: on the packed files the public site serves (tests/fixtures/convenience-map-routes-packed/,
//     the same two blocks through tools/travel/convenience-routes-pack.py), every trip type, and on the plain files the
//     board copy serves, one trip type.
//   - Convenience map's grid of small maps (Bryan, 2026-12-06), in Chromium at a laptop's,
//     a tablet's and a phone's size: the key is in the side column and none sits among the maps; every tile is taller
//     than wide and labelled "Name (NN%)" on one line, its name whole, with no group headings; the post office (the
//     less frequent errand of it and the laundromat) has no tile; seven columns on a laptop and all 20 tiles in view,
//     five on a tablet, and on a phone four tiles show whole under the control bar. The key is one horizontal bar of
//     about eight steps titled "% of people free to not drive" with no counts of residents. The
//     page title sits over the grid, and one trip's map is titled "Who has a Safe and Convenient Way to ..." with
//     "NN% people are free to not drive" on one line under it, the title in the same place in both views.
//   - Convenience map and comfort map as published: load, tap the map, and the panel fills.
//   - Convenience map, one trip type: each of Bike only, Walk only and the car switch recolours the blocks.
//   - Their controls on a phone (Bryan, 2026-12-05: "Keep these controls available fixed up top and try to condense
//     them on mobile when I scroll down"): scrolled past them, a bar of 44 px or less at the top names the current
//     choices, and a tap opens the full controls; on a laptop the bar never shows. The comfort map's time of day
//     picker shows each period's hours, "Weekday PM peak (3:30 to 6:30 pm)" (lib/traffic_periods.py label()).
//
// The pages are rendered by the site's own page modules (src/pages/), so a change to a page's template is what gets
// tested. Run: node tests/map-pages-browser-test.mjs [chromium|webkit] (both by default). Needs Playwright's
// browsers: npx playwright install chromium webkit.

import http from "node:http";
import fs from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit, devices } from "playwright";

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));
const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes");
const FIX_PACKED = nodePath.join(HERE, "fixtures", "convenience-map-routes-packed");
const cm = await import("../src/pages/transportation-convenience-map.mjs");
const comfort = await import("../src/pages/transportation-comfort-map.mjs");

// -- the pages, served from memory -----------------------------------------------------------------------------
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const add = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
for (const m of [cm, comfort]) {
  add(m.path + "/", await m.render(), "text/html; charset=utf-8");
  for (const pg of await m.pages()) add(pg.path, pg.html, typeOf(pg.path));
}
// the route view: the published page with the route files switched on (or, with routes.json, switched to the real
// build's), stamped as the fixture's version.json is
// (the page's data is data.json beside it, src/pages/transportation-convenience-map.mjs)
const html = files.get(cm.path + "/").body.toString(), pageData = files.get(cm.path + "/data.json").body.toString();
const ROUTES_KEY = /"routes":(false|"[0-9a-f]+")/g;
if ((pageData.match(ROUTES_KEY) || []).length !== 1) throw new Error('the convenience map data no longer carries its "routes" stamp once');
const RV = "/route-view", RVP = "/route-view-packed";
for (const [dir, stamp] of [[RV, "fixture"], [RVP, "fixture"], [RV + "-stale", "an-older-build"]]) {
  add(dir + "/", html);
  add(dir + "/data.json", pageData.replace(ROUTES_KEY, `"routes":"${stamp}"`), "application/json");
}
for (const [dir, fix] of [[RV, FIX], [RV + "-stale", FIX], [RVP, FIX_PACKED]]) {
  add(dir + "/markers.json", files.get(cm.path + "/markers.json").body, "application/json");
  // the blocks' minutes, which a panel fetches when it opens (src/convenience-lite.mjs)
  for (const [p, f] of files) if (p.startsWith(cm.path + "/rows/")) add(dir + p.slice(cm.path.length), f.body, "application/json");
  for (const f of fs.readdirSync(nodePath.join(fix, "routes"))) add(dir + "/routes/" + f, fs.readFileSync(nodePath.join(fix, "routes", f)), "application/json");
}
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port;

// -- helpers ---------------------------------------------------------------------------------------------------
let failures = 0, passes = 0;
function check(ok, what) { if (ok) passes++; else { failures++; console.log("  FAIL " + what); } }

const PROFILES = {
  chromium: { engine: chromium, ctx: { viewport: { width: 1366, height: 768 } }, touch: false, label: "Chromium 1366, mouse" },
  webkit: { engine: webkit, ctx: { ...devices["iPhone 13"] }, touch: true, label: "WebKit iPhone 13, taps" },
};

// a point inside block i's outline, in page pixels, after centring the map on it at street zoom
async function blockPoint(page, i) {
  return page.evaluate(async (i) => {
    const map = document.getElementById("map").sfGL;
    // the whole city in view first: a source's features are only those of the tiles on screen
    map.jumpTo({ center: [-122.44, 37.76], zoom: 11.5 });
    await new Promise((ok) => map.once("idle", ok));
    const f = map.querySourceFeatures("b", { filter: ["==", ["get", "i"], i] })[0];
    if (!f) return null;
    const ring = f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    // the ring's vertex mean, nudged to the ring's nearest vertex midpoint if the mean falls outside (a concave block)
    let x = 0, y = 0; ring.forEach((p) => { x += p[0]; y += p[1]; }); x /= ring.length; y /= ring.length;
    map.jumpTo({ center: [x, y], zoom: 16 });
    await new Promise((ok) => map.once("idle", ok));
    const r = map.getCanvas().getBoundingClientRect(), p = map.project([x, y]);
    return { x: r.left + p.x, y: r.top + p.y };
  }, i);
}
// rendered features on any of the layers named (each route layer has a "-b" copy for the cross-fade)
async function rendered(page, layers) {
  return page.evaluate(async (layers) => {
    const map = document.getElementById("map").sfGL;
    await new Promise((ok) => (map.loaded() ? ok() : map.once("idle", ok)));
    const ids = layers.flatMap((l) => [l, l + "-b"]).filter((l) => map.getLayer(l));
    return map.queryRenderedFeatures({ layers: ids }).length;
  }, layers);
}
async function tapAt(page, prof, pt) { if (prof.touch) await page.touchscreen.tap(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); }
async function tapEl(page, prof, loc) { await loc.scrollIntoViewIfNeeded(); if (prof.touch) await loc.tap(); else await loc.click(); }
const settle = (page, ms = 900) => page.waitForTimeout(ms);
const ROUTE_LAYERS = ["rt-line", "rt-walk", "rt-alt", "rt-gap"];
const DEST_LAYERS = ["rt-pt", "sp-c", "wk-l"];

async function routeView(browser, prof, dir, onlyKinds) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const fetched = []; page.on("request", (r) => { if (/\/routes\//.test(r.url())) fetched.push(new URL(r.url()).pathname.replace(/.*\/routes\//, "")); });
  await page.goto(BASE + dir + "/?kind=grocery");
  await page.waitForFunction(() => document.getElementById("map").sfGL && document.getElementById("map").sfGL.sfLoaded, null, { timeout: 60000 });
  const kinds = await page.$$eval("#kind option", (o) => o.map((x) => x.value).filter((v) => v !== "all"));
  check(kinds.length >= 20, `${prof.label}: the Trip menu lists every trip type (${kinds.length})`);
  for (const kind of onlyKinds || kinds) {
    // work and high school are spread trips: the second block has the most of both on file
    const block = kind === "work" || kind === "high" ? 825 : 3261;
    await page.selectOption("#kind", kind);
    await settle(page, 400);
    const pt = await blockPoint(page, block);
    check(pt, `${prof.label} ${kind}: block ${block} is on the map`);
    if (!pt) continue;
    await tapAt(page, prof, pt);
    await page.waitForFunction(() => /Census block/.test(document.getElementById("panel").innerText) && !/Loading the route/.test(document.getElementById("panel").innerText), null, { timeout: 15000 }).catch(() => {});
    await settle(page);
    const panel = await page.$eval("#panel", (e) => e.innerText);
    check(/Census block/.test(panel), `${prof.label} ${kind}: the tap opens the block's panel`);
    check(!/didn't load|updated since/.test(panel), `${prof.label} ${kind}: the route loaded (${panel.replace(/\s+/g, " ").slice(0, 80)})`);
    // outlined, or, zoomed out to a spread trip's destinations where the outline is too small to draw, marked Home
    check(await rendered(page, ["b-sel", "rt-home"]) > 0, `${prof.label} ${kind}: the tapped block is outlined or marked`);
    check(await rendered(page, DEST_LAYERS) > 0, `${prof.label} ${kind}: the trip's destinations draw`);
    const rows = await page.$$eval("#panel tr[data-rm]", (t) => t.map((x) => x.dataset.rm));
    if (kind !== "work" && kind !== "high") check(rows.includes("car"), `${prof.label} ${kind}: the Car row can be tapped (rows: ${rows.join(", ")})`);
    for (const m of rows) {
      await tapEl(page, prof, page.locator(`#panel tr[data-rm="${m}"]`));
      await settle(page);
      check(await page.$eval(`#panel tr[data-rm="${m}"]`, (t) => t.classList.contains("rt")).catch(() => false), `${prof.label} ${kind}: tapping ${m} marks its row as the one drawn`);
      check(await rendered(page, ROUTE_LAYERS) > 0, `${prof.label} ${kind}: tapping ${m} draws a route`);
    }
  }
  check(!errors.length, `${prof.label} ${dir}: no script errors (${errors.slice(0, 2).join("; ")})`);
  // a packed file carries its own places: a tap fetches the block's file and the build stamp, never places.json
  if (dir === RVP) check(!fetched.includes("places.json"), `${prof.label}: packed route files need no places.json (fetched ${[...new Set(fetched)].join(", ")})`);
  if (dir !== RV) { await page.close(); return; }
  // a page opened before the route files were rebuilt says so, rather than drawing nothing
  await page.goto(BASE + RV + "-stale/?kind=grocery&block=0303013002");
  await page.waitForFunction(() => /updated since/.test(document.getElementById("panel").innerText), null, { timeout: 20000 }).catch(() => {});
  check(/updated since/.test(await page.$eval("#panel", (e) => e.innerText)), `${prof.label}: a page older than its route files asks for a reload`);
  await page.close();
}

async function panelFills(browser, prof, path, query = "") {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + path + "/" + query);
  await page.waitForFunction(() => document.getElementById("map").sfGL && document.getElementById("map").sfGL.sfLoaded, null, { timeout: 60000 });
  const before = await page.$eval("#panel", (e) => e.innerText);
  let after = before;
  // into the Mission at street zoom, then taps across the middle of the map until one lands on something
  await page.evaluate(async () => { const map = document.getElementById("map").sfGL; map.jumpTo({ center: [-122.4194, 37.7599], zoom: 16 }); await new Promise((ok) => map.once("idle", ok)); });
  const canvas = page.locator("#map canvas.maplibregl-canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  for (const [fx, fy] of [[0.5, 0.5], [0.45, 0.55], [0.55, 0.45], [0.4, 0.4], [0.6, 0.6]]) {
    await tapAt(page, prof, { x: box.x + box.width * fx, y: box.y + box.height * fy });
    await settle(page, 1200);
    after = await page.$eval("#panel", (e) => e.innerText);
    if (after !== before) break;
  }
  check(after !== before && after.trim().length > 20, `${prof.label} ${path}: a tap on the map fills the panel`);
  check(!errors.length, `${prof.label} ${path}: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// the grid of small maps at a laptop's, a tablet's and a phone's size (Chromium only: the layout is CSS, the same in
// every engine)
async function gridLayout(browser) {
  const sizes = [
    { name: "laptop 1366x768", ctx: { viewport: { width: 1366, height: 768 } }, cols: 7 },
    { name: "tablet 1024x768", ctx: { viewport: { width: 1024, height: 768 } }, cols: 5 },
    { name: "tablet 820x1180", ctx: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }, cols: 5, stacked: true },
    { name: "phone 390x844", ctx: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, cols: 2, phone: true },
  ];
  for (const z of sizes) {
    const page = await browser.newPage(z.ctx);
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(BASE + cm.path + "/");
    await page.waitForFunction(() => document.querySelectorAll("#multi .sm[data-k] .pc").length && /\d/.test(document.querySelector("#multi .sm[data-k] .pc").textContent), null, { timeout: 60000 });
    await settle(page, 500);
    const g = await page.evaluate(() => {
      const side = document.querySelector(".side"), keys = document.querySelector(".keys"), multi = document.getElementById("multi");
      const cards = [...multi.querySelectorAll(".sm[data-k]")].map((e) => { const r = e.getBoundingClientRect(), n = e.querySelector(".nm"); return { k: e.dataset.k, w: r.width, h: r.height, left: Math.round(r.left), label: e.innerText.trim().replace(/\s+/g, " "), lines: Math.round(e.querySelector("h3").getBoundingClientRect().height / 14), cut: !n || n.scrollWidth > n.clientWidth + 1 }; });
      const t = document.getElementById("title").getBoundingClientRect(), m = multi.getBoundingClientRect(), st = document.querySelector(".stage").getBoundingClientRect();
      return { inSide: side.contains(keys) && getComputedStyle(keys).display !== "none" && keys.querySelectorAll("#key li").length > 0, keyInGrid: multi.querySelectorAll(".key-cell, .key").length, groups: multi.querySelectorAll(".g").length, cards,
        keyTitle: document.getElementById("key-title").textContent, keyText: keys.innerText, steps: keys.querySelectorAll(".sbar span").length,
        titleOver: t.bottom <= m.top + 1 && t.left >= st.left - 1 && t.right <= st.right + 1, titleTop: t.top + scrollY };
    });
    const L = z.name;
    check(g.inSide, `${L}: the key is in the side column`);
    check(g.keyInGrid === 0, `${L}: no key among the maps`);
    check(g.keyTitle === "% of people free to not drive", `${L}: the key is titled "% of people free to not drive" (${g.keyTitle})`);
    check(g.steps >= 7 && g.steps <= 9, `${L}: the key is one bar of about eight steps (${g.steps})`);
    check(!/resident/i.test(g.keyText) && !/\d{1,3},\d{3}/.test(g.keyText), `${L}: the key counts no residents (${g.keyText.replace(/\s+/g, " ")})`);
    check(g.titleOver, `${L}: the page title sits over the grid`);
    check(g.groups === 0, `${L}: no group headings on the tiles`);
    check(g.cards.length === 20 && !g.cards.some((c) => c.k === "post"), `${L}: 20 tiles and none for the post office (${g.cards.length})`);
    check(g.cards.some((c) => c.k === "laundry"), `${L}: the laundromat keeps its tile`);
    const wide = g.cards.filter((c) => !(c.h > c.w));
    check(!wide.length, `${L}: every tile is taller than wide (${wide.slice(0, 2).map((c) => c.k + " " + Math.round(c.w) + "x" + Math.round(c.h)).join(", ")})`);
    const bad = g.cards.filter((c) => !/^[A-Z][A-Za-z &.]+ \(\d{1,3}%\)$/.test(c.label) || c.lines > 1 || c.cut);
    check(!bad.length, `${L}: every tile reads "Name (NN%)" on one line, its name whole (${bad.slice(0, 3).map((c) => JSON.stringify(c.label)).join(", ")})`);
    check(g.cards.some((c) => c.label.startsWith("Large parks (")) && g.cards.some((c) => c.label.startsWith("Work (")), `${L}: the tiles say "Work (NN%)" and "Large parks (NN%)"`);
    const cols = new Set(g.cards.map((c) => c.left)).size;
    check(cols === z.cols, `${L}: ${z.cols} columns of tiles (${cols})`);
    if (z.phone) {
      // scrolled to the grid, under the 40 px control bar, four tiles show whole
      await page.evaluate(() => { const r = document.querySelector("#multi .sm[data-k]").getBoundingClientRect(); window.scrollTo(0, scrollY + r.top - 48); });
      await settle(page, 500);
      const whole = await page.evaluate(() => [...document.querySelectorAll("#multi .sm[data-k]")].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 40 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }).length);
      check(whole >= 4, `${L}: four tiles show whole under the control bar (${whole})`);
      await page.evaluate(() => window.scrollTo(0, 0));
    } else {
      const whole = await page.evaluate(() => [...document.querySelectorAll("#multi .sm[data-k]")].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).length);
      check(whole === 20, `${L}: all 20 tiles show at once (${whole})`);
    }
    // one trip's map: its own title in the same place, and its share on one line under it
    await page.locator('#multi .sm[data-k="park50"]').click();
    await settle(page, 500);
    const one = await page.evaluate(() => { const t = document.getElementById("title"), s = document.getElementById("sub"); return { title: t.firstChild.nodeValue.trim(), top: t.getBoundingClientRect().top + scrollY, sub: s.innerText.trim(), subH: s.getBoundingClientRect().height, preview: !!t.querySelector(".early-preview") }; });
    check(one.title === "Who has a Safe and Convenient Way to a Large Park", `${L}: one trip's title (${one.title})`);
    check(/^\d{1,3}% people are free to not drive$/.test(one.sub) && one.subH <= 24, `${L}: its share on one line under the title (${one.sub}, ${one.subH}px)`);
    check(one.preview, `${L}: the title keeps its Early preview label`);
    // (an upright tablet's grid sits under the controls and its map beside them, so there the title moves with the layout)
    if (!z.phone && !z.stacked) check(Math.abs(one.top - g.titleTop) < 1, `${L}: the title doesn't move between the grid and one trip (${g.titleTop} to ${one.top})`);
    check(!errors.length, `${L}: no script errors (${errors.slice(0, 2).join("; ")})`);
    await page.close();
  }
  // a link straight to one trip
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(BASE + cm.path + "/?kind=work");
  await page.waitForFunction(() => /% people are free/.test(document.getElementById("sub").innerText), null, { timeout: 60000 });
  check((await page.$eval("#title", (t) => t.firstChild.nodeValue.trim())) === "Who has a Safe and Convenient Way to Work", "?kind=work: titled \"Who has a Safe and Convenient Way to Work\"");
  const kt = await page.$eval(".keys", (k) => k.innerText);
  check(/% of people free to not drive/i.test(kt) && !/resident/i.test(kt), `?kind=work: the same key, no counts (${kt.replace(/\s+/g, " ").slice(0, 80)})`);
  await page.close();
}

// one trip type's map follows the Muni, Bike and Walk boxes and the car switch (Bryan, 2026-12-06: "map doesn't change
// when I change modes to Bike only or Walk only"): each choice recolours the blocks, not only the legend
async function modesRepaint(browser, prof, path) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + path + "/?kind=grocery");
  await page.waitForFunction(() => document.getElementById("map").sfGL && document.getElementById("map").sfGL.sfLoaded, null, { timeout: 60000 });
  // the blocks' colours as drawn: the fill source's features, whole city in view
  const colours = () => page.evaluate(async () => {
    const map = document.getElementById("map").sfGL;
    map.jumpTo({ center: [-122.44, 37.76], zoom: 11.5 });
    await new Promise((ok) => map.once("idle", ok));
    const c = {}; map.querySourceFeatures("b").forEach((f) => { c[f.properties.i] = f.properties.c; });
    return c;
  });
  const differ = (a, b) => Object.keys(a).filter((i) => i in b && a[i] !== b[i]).length;
  const box = (v) => page.locator(`#modes-w input[value="${v}"]`);
  const pick = async (want) => {   // check the boxes in want first, so one always stays checked
    for (const v of ["1", "2", "4"]) if (want.includes(v) && !(await box(v).isChecked())) await tapEl(page, prof, box(v));
    for (const v of ["1", "2", "4"]) if (!want.includes(v) && (await box(v).isChecked())) await tapEl(page, prof, box(v));
    await settle(page, 300);
  };
  const all = await colours();
  check(Object.keys(all).length > 1000, `${prof.label}: the blocks draw (${Object.keys(all).length})`);
  await pick(["2"]); const bike = await colours();
  check(differ(all, bike) > 100, `${prof.label}: Bike only recolours the map (${differ(all, bike)} blocks change)`);
  await pick(["4"]); const walk = await colours();
  check(differ(bike, walk) > 100, `${prof.label}: Walk only recolours the map (${differ(bike, walk)} blocks change)`);
  await pick(["1", "2", "4"]); const back = await colours();
  check(differ(all, back) === 0, `${prof.label}: all three boxes again draws the first map (${differ(all, back)} blocks differ)`);
  if (await page.locator("#car").count()) {   // the switch's styled track covers its input: tap the label
    await tapEl(page, prof, page.locator("label.car")); await settle(page, 300);
    const withCar = await colours();
    check(differ(all, withCar) > 100, `${prof.label}: the car switch recolours the map (${differ(all, withCar)} blocks change)`);
  }
  check(!errors.length, `${prof.label} ${path}: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// the compact control bar: hidden until the page scrolls past the controls, then names the choices; a tap opens them
async function controlBar(browser, prof, path, query, picks) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + path + "/" + query);
  await page.waitForFunction(() => document.getElementById("map").sfGL && document.getElementById("map").sfGL.sfLoaded, null, { timeout: 60000 });
  const shown = () => page.$eval("#cbar", (b) => { const r = b.getBoundingClientRect(); return getComputedStyle(b).display !== "none" && r.height > 0 ? { h: r.height, top: r.top, text: b.innerText } : null; });
  check(!(await shown()), `${prof.label} ${path}: no control bar before scrolling`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await settle(page, 500);
  const bar = await shown();
  if (!prof.touch) {
    check(!bar, `${prof.label} ${path}: no control bar on a laptop`);
  } else {
    check(bar && bar.top === 0 && bar.h <= 44, `${prof.label} ${path}: scrolled down, a short bar sits at the top (${JSON.stringify(bar)})`);
    const want = await page.$$eval(picks.join(","), (els) => els.map((e) => e.tagName === "SELECT" ? e.options[e.selectedIndex].text : e.textContent.trim()));
    for (const w of want) check(bar && bar.text.includes(w), `${prof.label} ${path}: the bar names "${w}" (${bar && bar.text})`);
    await page.tap("#cbar");
    await settle(page, 300);
    const ctl = await page.$eval("#ctl", (c) => { const r = c.getBoundingClientRect(); return { top: Math.round(r.top), h: r.height }; });
    check(ctl.top === 40 && ctl.h > 40, `${prof.label} ${path}: a tap on the bar opens the controls under it (${JSON.stringify(ctl)})`);
    await page.tap("#cbar");
    await settle(page, 300);
    check(!(await page.$eval("body", (b) => b.classList.contains("ctl-open"))), `${prof.label} ${path}: a second tap closes them`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page, 500);
    check(!(await shown()), `${prof.label} ${path}: back at the top, the bar goes`);
  }
  check(!errors.length, `${prof.label} ${path}: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// the comfort map's time of day picker: each period with its hours
async function periodHours(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  await page.goto(BASE + comfort.path + "/");
  await page.waitForFunction(() => document.querySelectorAll("#tod option").length > 1, null, { timeout: 60000 });
  const opts = await page.$$eval("#tod option", (o) => o.map((x) => x.textContent));
  for (const w of ["Weekday AM peak (6 to 9 am)", "Weekday PM peak (3:30 to 6:30 pm)", "Weekday night (10 pm to 6 am)"]) check(opts.includes(w), `${prof.label}: the When picker offers "${w}" (${opts.join(" | ")})`);
  check(opts.every((t) => /^[A-Z][^()]+ \([^()]+\)$/.test(t)), `${prof.label}: every period names its hours`);
  await page.close();
}

const which = process.argv[2] ? [process.argv[2]] : Object.keys(PROFILES);
for (const name of which) {
  const prof = PROFILES[name];
  const browser = await prof.engine.launch();
  console.log("== " + prof.label);
  await routeView(browser, prof, RVP);                 // the packed files the public site serves, every trip type
  await routeView(browser, prof, RV, ["grocery", "work"]);   // the board copy's plain files
  if (name === "chromium") await gridLayout(browser);
  await panelFills(browser, prof, cm.path, "?kind=grocery");   // one trip type's map: all trip types opens as small multiples
  await modesRepaint(browser, prof, cm.path);
  await panelFills(browser, prof, comfort.path);
  await controlBar(browser, prof, cm.path, "?kind=grocery", ["#kind", "#where"]);
  await controlBar(browser, prof, comfort.path, "", ['.seg button[aria-pressed="true"]', "#tod", "#dist"]);
  await periodHours(browser, prof);
  await browser.close();
}
server.close();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
