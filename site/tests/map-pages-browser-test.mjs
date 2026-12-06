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
//   - Convenience map and comfort map as published: load, tap the map, and the panel fills.
//   - Convenience map, one trip type: each of Bike only, Walk only and the car switch recolours the blocks.
//   - Their controls on a phone (Bryan, 2026-12-05: "Keep these controls available fixed up top and try to condense
//     them on mobile when I scroll down"): scrolled past them, a bar of 44 px or less at the top names the current
//     choices, and a tap opens the full controls; on a laptop the bar never shows. The comfort map's time of day
//     picker shows each period's hours, "Weekday PM peak (3:30 to 6:30 pm)" (lib/traffic_periods.py label()).
//   - The comfort map's layers: the HIN, the selected mode's injuries, the comfort scores (or traffic and speed) and
//     the all-ages bike network each draw, stack in that order, and the network draws Slow Streets; each corner style
//     draws corners and streets, each Advanced slider changes the paint, and the URL keeps them.
//   - The comfort map's scale (Bryan, 2026-12-06: "Terrible color scheme. The good end looks just
//     like the bad end ... collapse 90 and 95 to just 90%+ ... let me filter to just segments better than a specific
//     level ... No need to show stairways separately"): seven classes whose counts sum to the scored blocks and
//     corners, for walking and biking; the slider, from the keyboard, hides everything under the level and puts it in
//     the URL; no stairway entry; the colours' lightness falls at every step and the two ends differ by 0.35 or more.
//   - The comfort map's When menu on a laptop (Bryan, 2026-12-06: "The When dropdown has too many
//     wrapping options on desktop"): each period, picked, shows whole on one line of the menu.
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

// The comfort map's layer stack (Bryan, 2026-12-06: "first HIN. Then on top of that all injuries
// involving that mode. And then on top of that our stress map", traffic and speed in one layer, and the all-ages bike
// network with Slow Streets on top) and its three corner styles with Advanced.
async function comfortLayers(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + comfort.path + "/?mode=bike&ctx=hin,inj,fac&z=15.6&lat=37.7620&lng=-122.4215");
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  const at = (z, lng, lat) => page.evaluate(async ([z, lng, lat]) => {
    const map = document.getElementById("map").sfGL;
    map.jumpTo({ center: [lng, lat], zoom: z });
    await new Promise((ok) => { map.once("idle", ok); map.triggerRepaint(); });
    const n = (id) => (map.getLayer(id) ? map.queryRenderedFeatures({ layers: [id] }).length : 0);
    const on = (id) => !!map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";
    return { hin: n("hin"), inj: n("inj"), heat: on("inj-heat"), bike: n("bike"), walk: n("walk"), corners: n("corners"), vph: n("vph"),
      fac: n("fac"), slow: map.queryRenderedFeatures({ layers: ["fac"] }).filter((f) => f.properties.sl === 1).length,
      order: map.getStyle().layers.map((l) => l.id) };
  }, [z, lng, lat]);
  let r = await at(15.6, -122.4215, 37.762);
  check(r.hin > 0, `${prof.label}: the HIN draws (${r.hin})`);
  check(r.inj > 0, `${prof.label}: injuries to people biking draw as rings at street zoom (${r.inj})`);
  check(r.bike > 0 && r.corners > 0, `${prof.label}: the comfort scores draw over them (${r.bike} blocks, ${r.corners} corners)`);
  check(r.fac > 0, `${prof.label}: the all-ages bike network draws (${r.fac})`);
  const ix = (id) => r.order.indexOf(id);
  const stack = ["hin", "inj-heat", "vph", "bike", "fac", "corners", "inj"];
  check(stack.every((id, k) => ix(id) >= 0 && (k === 0 || ix(stack[k - 1]) < ix(id))), `${prof.label}: the stack runs HIN, injury shading, traffic, comfort, bike network, corners, injury rings (${stack.map(ix).join(" ")})`);
  r = await at(12.3, -122.44, 37.76);
  check(r.heat, `${prof.label}: at city zoom the injuries are a shading`);
  check(r.slow > 0, `${prof.label}: the bike network draws Slow Streets (${r.slow} pieces)`);
  // only the selected mode's injuries: the filter follows the Walking / Biking switch
  const injFilter = () => page.evaluate(() => JSON.stringify(document.getElementById("map").sfGL.getFilter("inj")));
  check((await injFilter()).includes(",1]"), `${prof.label}: the injury layer shows people biking on the biking map`);
  await page.evaluate(() => document.getElementById("m-walk").click());
  check((await injFilter()).includes(",0]"), `${prof.label}: and people walking on the walking map`);
  check(/walking/.test(await page.textContent("#lt-inj")), `${prof.label}: its label says walking`);
  // traffic and speed replace the comfort scores; turning both off leaves the HIN and injuries
  const tick = (id, on) => page.evaluate(([id, on]) => { const x = document.getElementById("cx-" + id); x.checked = on; x.dispatchEvent(new Event("change")); }, [id, on]);
  await tick("vph", true);
  r = await at(13.5, -122.42, 37.765);
  check(r.vph > 0 && r.walk === 0 && r.corners === 0, `${prof.label}: Traffic and speed replaces the comfort scores (${r.vph} traffic lines, ${r.walk} blocks, ${r.corners} corners)`);
  check(await page.evaluate(() => { const k = document.getElementById("tkey"); return !k.hidden && k.getBoundingClientRect().height > 0; }), `${prof.label}: the traffic view shows its key`);
  const w = await page.evaluate(() => JSON.stringify(document.getElementById("map").sfGL.getPaintProperty("vph", "line-width")));
  check(w.includes('"mph"'), `${prof.label}: the traffic layer's width is speed`);
  await tick("vph", false);
  r = await at(13.5, -122.42, 37.765);
  check(r.vph === 0 && r.walk === 0 && r.hin > 0, `${prof.label}: with neither, the HIN and injuries stand alone`);
  await tick("cmf", true);
  await page.waitForFunction(() => !/top=/.test(location.search), null, { timeout: 3000 }).catch(() => {});
  check(/top=/.test(page.url()) === false, `${prof.label}: the comfort scores are the URL's default (${page.url()})`);
  // the corner styles: each draws corners and streets, and Advanced changes the paint
  for (const st of ["balanced", "stations", "corners"]) {
    await page.evaluate((st) => { const s = document.getElementById("cst"); s.value = st; s.dispatchEvent(new Event("change")); }, st);
    r = await at(14.5, -122.4215, 37.762);
    check(r.walk > 0 && r.corners > 0, `${prof.label}: the ${st} style draws streets and corners (${r.walk}, ${r.corners})`);
  }
  const paint = () => page.evaluate(() => { const m = document.getElementById("map").sfGL; return JSON.stringify([m.getPaintProperty("corners", "circle-radius"), m.getPaintProperty("corners", "circle-opacity"), m.getPaintProperty("corners", "circle-stroke-width"), m.getPaintProperty("walk", "line-width")]); });
  for (const [k, v] of [["cs", 2], ["co", 0.2], ["f0", 13], ["f1", 16], ["cw", 2.5], ["sw", 2]]) {
    const before = await paint();
    await page.evaluate(([k, v]) => { const x = document.getElementById("adv-" + k); x.value = v; x.dispatchEvent(new Event("input")); }, [k, v]);
    check((await paint()) !== before, `${prof.label}: Advanced ${k} changes the map's paint`);
  }
  await page.waitForFunction(() => /cs=2/.test(location.search) && /sw=2/.test(location.search), null, { timeout: 15000 }).catch(() => {});
  check(/cst=corners/.test(page.url()) && /cs=2/.test(page.url()) && /sw=2/.test(page.url()), `${prof.label}: the style and Advanced values are in the URL (${page.url()})`);
  await page.goto(page.url());
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  check(await page.evaluate(() => document.getElementById("cst").value === "corners" && document.getElementById("adv-cs").value === "2"), `${prof.label}: a shared link restores them`);
  check(!errors.length, `${prof.label}: no script errors on the layers (${errors.slice(0, 2).join("; ")})`);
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
  if (!prof.touch) {
    // each option, picked: the menu stays one line high and its words fit inside it, less the arrow
    const fits = await page.evaluate(async () => {
      const sel = document.getElementById("tod"), cs = getComputedStyle(sel), ctx = document.createElement("canvas").getContext("2d");
      await document.fonts.ready;
      ctx.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20, lineH = parseFloat(cs.fontSize) * 1.6;
      return [...sel.options].map((o) => ({ t: o.label, w: Math.round(ctx.measureText(o.label).width), room: Math.round(room), h: sel.getBoundingClientRect().height, lineH, white: cs.whiteSpace }));
    });
    for (const f of fits) check(f.w <= f.room && f.h <= f.lineH + 16, `${prof.label}: the When menu shows "${f.t}" on one line (${f.w} of ${f.room} px, ${f.h} px high)`);
  }
  await page.close();
}

// OKLab lightness of a CSS rgb() colour
function okL(css) {
  const [r, g, b] = css.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  return 0.2104542553 * Math.cbrt(l) + 0.793617785 * Math.cbrt(m) - 0.0040720468 * Math.cbrt(s);
}
async function comfortScale(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + comfort.path + "/?mode=bike");
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  // the scored totals from the data the page reads (blocks.json carries the default time of day): a block whose two
  // directions differ for biking is drawn, and counted, once per direction
  const tot = await page.evaluate(async () => {
    const b = await (await fetch("blocks.json")).json(), c = await (await fetch("corners.json")).json();
    return { bike: b.bike.reduce((s, p) => s + (p ? (p.length > 1 ? p.length : 1) : 0), 0), walk: b.walk.filter((v) => v != null).length,
      cbike: c.bike.filter((v) => v != null).length, cwalk: c.walk.filter((v) => v != null).length };
  });
  const legend = () => page.evaluate(() => ({
    cells: [...document.querySelectorAll("#scale .sc-c")].map((e) => getComputedStyle(e).backgroundColor),
    blocks: [...document.querySelectorAll("#scale .sc-n:not(.c)")].map((e) => +e.dataset.n),
    corners: [...document.querySelectorAll("#scale .sc-n.c")].map((e) => +e.dataset.n),
    text: document.querySelector(".keys").innerText,
  }));
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  let L = await legend();
  check(L.cells.length === 7, `${prof.label}: the comfort scale has 7 classes (${L.cells.length})`);
  check(L.blocks.length === 7 && sum(L.blocks) === tot.bike, `${prof.label}: biking, the block counts sum to the ${tot.bike} scored blocks (${L.blocks.join(", ")})`);
  check(L.corners.length === 7 && sum(L.corners) === tot.cbike, `${prof.label}: biking, the corner counts sum to the ${tot.cbike} scored corners (${L.corners.join(", ")})`);
  check(!/stair/i.test(L.text), `${prof.label}: no stairway entry on the biking map`);
  const ls = L.cells.map(okL);
  check(ls.every((v, k) => k === 0 || v < ls[k - 1]), `${prof.label}: the scale's lightness falls at every step (${ls.map((v) => v.toFixed(2)).join(", ")})`);
  check(ls[0] - ls[6] >= 0.35, `${prof.label}: the two ends differ in lightness by 0.35 or more (${(ls[0] - ls[6]).toFixed(2)})`);
  // the slider, from the keyboard: four steps up is 70% or more
  const shares = () => page.evaluate(async () => {
    const map = document.getElementById("map").sfGL;
    map.jumpTo({ center: [-122.44, 37.76], zoom: 12 });
    await new Promise((ok) => map.once("idle", ok));
    return { b: map.queryRenderedFeatures({ layers: ["bike"] }).map((f) => f.properties.s), c: map.queryRenderedFeatures({ layers: ["corners"] }).map((f) => f.properties.b) };
  });
  const before = await shares();
  check(before.b.some((s) => s < 700), `${prof.label}: at first the map draws blocks under 70%`);
  await page.focus("#lvl");
  for (let k = 0; k < 4; k++) await page.keyboard.press("ArrowRight");
  await settle(page, 600);
  const after = await shares();
  check(after.b.length > 0 && after.b.every((s) => s >= 700), `${prof.label}: the slider at 70% leaves only blocks at 70% or more (${after.b.length} drawn, lowest ${Math.min(...after.b)})`);
  check(after.c.every((s) => s >= 700), `${prof.label}: and only corners at 70% or more (lowest ${Math.min(...after.c)})`);
  check(new URL(page.url()).searchParams.get("min") === "70", `${prof.label}: the level is in the URL (${page.url()})`);
  check(/70% or more/.test(await page.$eval("#sc-say", (e) => e.innerText)), `${prof.label}: the scale says what it shows`);
  // walking: the counts follow the mode
  await tapEl(page, prof, page.locator("#m-walk"));
  await settle(page, 600);
  L = await legend();
  check(sum(L.blocks) === tot.walk && sum(L.corners) === tot.cwalk, `${prof.label}: walking, the counts sum to the ${tot.walk} blocks and ${tot.cwalk} corners (${L.blocks.join(", ")} / ${L.corners.join(", ")})`);
  check(!errors.length, `${prof.label} comfort scale: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

const which = process.argv[2] ? [process.argv[2]] : Object.keys(PROFILES);
for (const name of which) {
  const prof = PROFILES[name];
  const browser = await prof.engine.launch();
  console.log("== " + prof.label);
  await routeView(browser, prof, RVP);                 // the packed files the public site serves, every trip type
  await routeView(browser, prof, RV, ["grocery", "work"]);   // the board copy's plain files
  await panelFills(browser, prof, cm.path, "?kind=grocery");   // one trip type's map: all trip types opens as small multiples
  await modesRepaint(browser, prof, cm.path);
  await panelFills(browser, prof, comfort.path);
  await controlBar(browser, prof, cm.path, "?kind=grocery", ["#kind", "#where"]);
  await controlBar(browser, prof, comfort.path, "", ['.seg button[aria-pressed="true"]', "#tod", "#dist"]);
  await periodHours(browser, prof);
  await comfortLayers(browser, prof);
  await comfortScale(browser, prof);
  await browser.close();
}
server.close();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
