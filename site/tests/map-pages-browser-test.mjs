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
//     "NN% of people are free to not drive" on one line under it, the title in the same place in both views.
//   - Convenience map on the dev server (scripts/dev-render.mjs, the board's staging copy): opened
//     with a block in its address, then a tap on another block, and each draws its route. The route files come from
//     the packed fixtures, stamped as the page's own build.
//   - Convenience map and comfort map as published: load, tap the map, and the panel fills.
//   - The mouse wheel, with no Ctrl or Cmd held, zooms the map on a full-screen tool (the Street Safety Map and the
//     comfort map), in Chromium with a mouse (Bryan, 2026-12-06: "Why doesn't the mouse wheel zoom the map?").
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
//     level ... No need to show stairways separately ... Is there a diverging scale we can use like color brewer
//     8-class PuOr?", split at 70%): eight classes in ColorBrewer's PuOr, orange under 70% and purple from 70%, with no counts and no
//     "Show" label, for walking and biking; the slider, from the keyboard, hides everything under the level and puts it
//     in the URL; no stairway entry; each side's lightness falls away from the 70% split.
//   - The comfort map's When menu on a laptop (Bryan, 2026-12-06: "The When dropdown has too many
//     wrapping options on desktop"): each period, picked, shows whole on one line of the menu.
//
// The pages are rendered by the site's own page modules (src/pages/), so a change to a page's template is what gets
// tested. Run: node tests/map-pages-browser-test.mjs [chromium|webkit] [--street-safety] (both by default; the flag
// runs the Street Safety layout checks alone, --comfort the comfort map's; --map-titles runs the map title and Reset checks alone). Needs Playwright's
// browsers: npx playwright install chromium webkit.
// --grid runs the grid of small maps' checks alone, in Chromium.

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import vmMod from "node:vm";
import { chromium, webkit, devices } from "playwright";

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));
const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes");
const FIX_PACKED = nodePath.join(HERE, "fixtures", "convenience-map-routes-packed");
const cm = await import("../src/pages/transportation-convenience-map.mjs");
const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const safety = await import("../src/pages/transportation-street-safety.mjs");
const sideStreet = await import("../src/pages/transportation-side-street-traffic.mjs");
const roles = await import("../src/pages/transportation-street-roles.mjs");
const planner = await import("../src/pages/transportation-muni-area-planner.mjs");
const optimizer = await import("../src/pages/transportation-muni-optimizer.mjs");

// -- the pages, served from memory -----------------------------------------------------------------------------
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const add = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
for (const m of [cm, comfort, safety, sideStreet]) {
  add(m.path + "/", await m.render(), "text/html; charset=utf-8");
  for (const pg of await m.pages()) add(pg.path, pg.html, typeOf(pg.path));
}
add(safety.path + "/", safety.render(), "text/html; charset=utf-8");
// the page-layout map tools whose title sits on the map: their pages, each map's data alongside
for (const m of [roles, planner, optimizer]) {
  add(m.path + "/", await m.render(), "text/html; charset=utf-8");
  for (const pg of await m.pages()) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
}
for (const pg of safety.pages()) if (!pg.path.startsWith(safety.path + "/view/")) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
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
// the dev server's renderer under /dev, with the packed fixtures as its route files, stamped as the page's build
const DEV = "/dev", DEV_ROUTES = fs.mkdtempSync(nodePath.join(os.tmpdir(), "cm-dev-routes-"));
for (const f of fs.readdirSync(nodePath.join(FIX_PACKED, "routes"))) fs.copyFileSync(nodePath.join(FIX_PACKED, "routes", f), nodePath.join(DEV_ROUTES, f));
const ROUTES_V = JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "routes.json"), "utf8")).v;
fs.writeFileSync(nodePath.join(DEV_ROUTES, "version.json"), JSON.stringify({ v: ROUTES_V }));
process.env.CONVENIENCE_ROUTES_DIR = DEV_ROUTES;
const devRender = await import("../scripts/dev-render.mjs");
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://x").pathname;
  if (pathname.startsWith(DEV + "/")) {
    const r = await devRender.respond(new Request("http://x" + req.url.slice(DEV.length) + (req.url.includes("?") ? "&" : "?") + "noreload"));
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "text/plain" });
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const f = files.get(decodeURIComponent(pathname));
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
// the same, waiting up to 6 s for the features to draw (a phone draws the picked block and its route a beat later)
async function renderedSoon(page, layers) {
  for (let k = 0; k < 12; k++) { const n = await rendered(page, layers); if (n > 0) return n; await page.waitForTimeout(500); }
  return 0;
}
async function tapAt(page, prof, pt) { if (prof.touch) await page.touchscreen.tap(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); }
async function tapEl(page, prof, loc) { await loc.scrollIntoViewIfNeeded(); if (prof.touch) await loc.tap(); else await loc.click(); }
const settle = (page, ms = 900) => page.waitForTimeout(ms);
// the page's core over the full data, in node, for the figures a panel should show (convenience-map-test.mjs's way)
const CMC = (() => {
  const { createContext, runInContext } = vmMod;
  const step = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(nodePath.join(HERE, "..", "src", "maplibre.mjs"), "utf8"))[1];
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  createContext(ctx);
  runInContext(fs.readFileSync(nodePath.join(HERE, "..", "..", "tools", "travel", "convenience-map-core.js"), "utf8").replace("__STEP__", step), ctx);
  return ctx.window.CMCore(JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "data.json"), "utf8")));
})();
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
    // on a phone the panel sits under the map, so the last kind's taps on its rows scrolled the map away: back to it
    // the map in view (on a phone the panel's summary sits above it, and a pick scrolls the panel into view), and the
    // page at rest, since a smooth scroll the last kind started can still be moving it; then the block's point
    const toMap = () => page.evaluate(() => document.getElementById("map").scrollIntoView({ block: "center", behavior: "instant" }));
    await toMap();
    let pt = await blockPoint(page, block);
    for (let k = 0; pt && k < 10; k++) {
      const y0 = await page.evaluate(() => scrollY);
      await settle(page, 300);
      const y1 = await page.evaluate(() => scrollY);
      const inView = await page.evaluate((p) => p.y >= 0 && p.y < innerHeight && p.x >= 0 && p.x < innerWidth, pt);
      if (y0 === y1 && inView) break;
      await toMap();
      pt = await blockPoint(page, block);
    }
    check(pt, `${prof.label} ${kind}: block ${block} is on the map`);
    if (!pt) continue;
    const hit = await page.evaluate((p) => { const e = document.elementFromPoint(p.x, p.y); return e ? e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : "") : "nothing"; }, pt);
    check(/canvas/.test(hit), `${prof.label} ${kind}: the block's spot is the map's, not covered (${hit})`);
    await tapAt(page, prof, pt);
    await page.waitForFunction(() => /Census block/.test(document.getElementById("panel").innerText) && !/Loading the route/.test(document.getElementById("panel").innerText), null, { timeout: 15000 }).catch(() => {});
    await settle(page);
    const panel = await page.$eval("#panel", (e) => e.innerText);
    check(/Census block/.test(panel), `${prof.label} ${kind}: the tap opens the block's panel`);
    check(!/didn't load|updated since/.test(panel), `${prof.label} ${kind}: the route loaded (${panel.replace(/\s+/g, " ").slice(0, 80)})`);
    // outlined, or, zoomed out to a spread trip's destinations where the outline is too small to draw, marked Home
    check(await renderedSoon(page, ["b-sel", "rt-home"]) > 0, `${prof.label} ${kind}: the tapped block is outlined or marked`);
    check(await renderedSoon(page, DEST_LAYERS) > 0, `${prof.label} ${kind}: the trip's destinations draw`);
    // Bryan, 2026-12-06, on the route panel: the old 70% rule's "No ride within 60 min on streets at least 70% of
    // people are comfortable on" goes ("Is this even still relevant? Remove."), and so does "Tap a mode to see its
    // route": each mode row is a button instead, with a chevron, a pointer, and the keyboard's focus ("add a clear
    // indicator on each mode that it's clickable")
    check(!/No (walk|ride) within \d+ min on streets at least/.test(panel), `${prof.label} ${kind}: no "No ride within ... on streets at least 70%" line`);
    check(!/Tap a mode/.test(panel), `${prof.label} ${kind}: no "Tap a mode to see its route" line`);
    const btns = await page.$$eval("#panel tr[data-rm]", (t) => t.map((x) => {
      x.focus();
      return { m: x.dataset.rm, role: x.getAttribute("role"), focus: document.activeElement === x, chev: (x.querySelector("td.chev") || {}).textContent, cursor: getComputedStyle(x).cursor };
    }));
    for (const b of btns) check(b.role === "button" && b.focus && b.chev === "›" && b.cursor === "pointer", `${prof.label} ${kind}: the ${b.m} row is a focusable button with a chevron (${JSON.stringify(b)})`);
    if (kind !== "work" && kind !== "high") {
      // the per-trip-type table left the block panel on 2026-12-07 (one trip type at a time, picked in the Trip menu)
      check(await page.$$eval("#panel table.kinds", (t) => t.length) === 0, `${prof.label} ${kind}: no per-trip-type table in the panel`);
      // the mode that works for the most of the block's people opens first, highlighted, its route drawn ("highlight
      // at first the mode that's convenient enough and works for the most people")
      const shown = await page.$eval("#panel tr.rt[data-rm]", (t) => t.dataset.rm).catch(() => null);
      const offered = btns.map((b) => b.m).filter((m) => m !== "car" && CMC.cell(block, kind)[CMC.MI[m]] != null);
      const top = Math.max(...offered.map((m) => CMC.shareOf(block, kind, m) || 0));
      check(shown && (CMC.shareOf(block, kind, shown) || 0) === top, `${prof.label} ${kind}: ${shown} opens first, the mode for the most people (${offered.map((m) => m + " " + CMC.shareOf(block, kind, m)).join(", ")})`);
    }
    const rows = btns.map((b) => b.m);
    if (kind !== "work" && kind !== "high") check(rows.includes("car"), `${prof.label} ${kind}: the Car row can be tapped (rows: ${rows.join(", ")})`);
    for (const m of rows) {
      await tapEl(page, prof, page.locator(`#panel tr[data-rm="${m}"]`));
      await settle(page);
      check(await page.$eval(`#panel tr[data-rm="${m}"]`, (t) => t.classList.contains("rt")).catch(() => false), `${prof.label} ${kind}: tapping ${m} marks its row as the one drawn`);
      check(await rendered(page, ROUTE_LAYERS) > 0, `${prof.label} ${kind}: tapping ${m} draws a route`);
    }
    // a row works from the keyboard: Enter on the focused row draws its route
    if (rows.length > 1 && !prof.touch) {
      await page.focus(`#panel tr[data-rm="${rows[0]}"]`); await page.keyboard.press("Enter"); await settle(page, 500);
      check(await page.$eval(`#panel tr[data-rm="${rows[0]}"]`, (t) => t.classList.contains("rt")).catch(() => false), `${prof.label} ${kind}: Enter on the ${rows[0]} row draws its route`);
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
  await page.goto(BASE + comfort.path + "/?mode=bike&lay=both&ctx=hin,inj,fac&z=15.6&lat=37.7620&lng=-122.4215");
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
  // the HIN is a band over the comfort and traffic lines, under the bike network, the corners and the injury points
  const stack = ["inj-heat", "vph", "bike", "hin", "fac", "corners", "inj"];
  check(stack.every((id, k) => ix(id) >= 0 && (k === 0 || ix(stack[k - 1]) < ix(id))), `${prof.label}: the stack runs injury shading, traffic, comfort, HIN, bike network, corners, injury rings (${stack.map(ix).join(" ")})`);
  r = await at(12.3, -122.44, 37.76);
  check(r.heat, `${prof.label}: at city zoom the injuries are a shading`);
  check(r.slow > 0, `${prof.label}: the bike network draws Slow Streets (${r.slow} pieces)`);
  // only the selected mode's injuries: the filter follows the Walking / Biking switch
  const injFilter = () => page.evaluate(() => JSON.stringify(document.getElementById("map").sfGL.getFilter("inj")));
  check((await injFilter()).includes(",1]"), `${prof.label}: the injury layer shows people biking on the biking map`);
  await page.evaluate(() => document.getElementById("m-walk").click());
  check((await injFilter()).includes(",0]"), `${prof.label}: and people walking on the walking map`);
  check(/walking/.test(await page.textContent("#lt-inj")), `${prof.label}: its label says walking`);
  // the Map Type buttons pick Traffic or the Comfort Score; there is always one of them
  const pickTop = (t) => page.evaluate((t) => document.querySelector(`#top button[data-top="${t}"]`).click(), t);
  await pickTop("traffic");
  r = await at(13.5, -122.42, 37.765);
  check(r.vph > 0 && r.walk === 0 && r.corners === 0, `${prof.label}: Traffic replaces the comfort scores (${r.vph} traffic lines, ${r.walk} blocks, ${r.corners} corners)`);
  check(await page.evaluate(() => { const k = document.getElementById("tkey"); return !k.hidden && k.getBoundingClientRect().height > 0; }), `${prof.label}: the traffic view shows its key`);
  const w = await page.evaluate(() => JSON.stringify(document.getElementById("map").sfGL.getPaintProperty("vph", "line-width")));
  check(w.includes('"mph"'), `${prof.label}: the traffic layer's width is speed`);
  await pickTop("comfort");
  await page.waitForFunction(() => !/top=/.test(location.search), null, { timeout: 3000 }).catch(() => {});
  check(/top=/.test(page.url()) === false, `${prof.label}: the comfort scores are the URL's default (${page.url()})`);
  // one corner style, Corners first, with no selector (Bryan, 2026-12-06: "use Corners first mode and drop the corners
  // selector"), and Advanced changes the paint
  check(await page.evaluate(() => !document.getElementById("cst") && !!document.getElementById("map").sfGL.getLayer("corners")), `${prof.label}: no corner-style selector, and the corners draw`);
  await page.evaluate(() => document.getElementById("m-bike").click());
  const paint = () => page.evaluate(() => { const m = document.getElementById("map").sfGL; return JSON.stringify([m.getPaintProperty("corners", "circle-radius"), m.getPaintProperty("corners", "circle-opacity"), m.getPaintProperty("corners", "circle-stroke-width"), m.getPaintProperty("bike", "line-width")]); });
  for (const [k, v] of [["cs", 2], ["co", 0.2], ["f0", 13], ["f1", 16], ["cw", 2.5], ["sw", 2]]) {
    const before = await paint();
    await page.evaluate(([k, v]) => { const x = document.getElementById("adv-" + k); x.value = v; x.dispatchEvent(new Event("input")); }, [k, v]);
    check((await paint()) !== before, `${prof.label}: Advanced ${k} changes the map's paint`);
  }
  await page.waitForFunction(() => /cs=2/.test(location.search) && /sw=2/.test(location.search), null, { timeout: 15000 }).catch(() => {});
  check(/cs=2/.test(page.url()) && /sw=2/.test(page.url()), `${prof.label}: the style and Advanced values are in the URL (${page.url()})`);
  await page.goto(page.url());
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  check(await page.evaluate(() => document.getElementById("adv-cs").value === "2"), `${prof.label}: a shared link restores them`);
  check(!errors.length, `${prof.label}: no script errors on the layers (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// the dev server (the board's staging copy) serves the route files: the block in the address draws its route, and so
// does a block tapped after it (Bryan, 2026-12-06: "Showing routing when I choose a census tract
// doesn't work?")
async function devServerRoutes(browser, prof) {
  check(cm.routesOn, `the convenience map draws routes (data/convenience-map/routes.json matches its blocks)`);
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + DEV + cm.path + "/?kind=caltrain&block=0171022002");
  await page.waitForFunction(() => document.getElementById("map").sfGL && document.getElementById("map").sfGL.sfLoaded, null, { timeout: 120000 });
  const routeIn = () => page.waitForFunction(() => /Census block/.test(document.getElementById("panel").innerText) && !/Loading the route/.test(document.getElementById("panel").innerText), null, { timeout: 15000 }).catch(() => {});
  await routeIn(); await settle(page);
  let panel = await page.$eval("#panel", (e) => e.innerText);
  check(!/didn't load|updated since/.test(panel), `${prof.label} dev server: the address's block loads its route (${panel.replace(/\s+/g, " ").slice(0, 80)})`);
  check(await rendered(page, ROUTE_LAYERS) > 0, `${prof.label} dev server: the address's block draws its route`);
  const pt = await blockPoint(page, 3261);
  check(pt, `${prof.label} dev server: block 3261 is on the map`);
  if (pt) {
    await tapAt(page, prof, pt);
    await page.waitForFunction(() => /0303013002/.test(document.getElementById("panel").innerText), null, { timeout: 15000 }).catch(() => {});
    await routeIn(); await settle(page);
    panel = await page.$eval("#panel", (e) => e.innerText);
    check(/0303013002/.test(panel) && !/didn't load|updated since/.test(panel), `${prof.label} dev server: the tapped block loads its route (${panel.replace(/\s+/g, " ").slice(0, 80)})`);
    check(await rendered(page, ROUTE_LAYERS) > 0, `${prof.label} dev server: the tapped block draws its route`);
  }
  check(!errors.length, `${prof.label} dev server: no script errors (${errors.slice(0, 2).join("; ")})`);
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
    { name: "laptop 1366x768", ctx: { viewport: { width: 1366, height: 768 } }, cols: 5 },
    { name: "tablet 1024x768", ctx: { viewport: { width: 1024, height: 768 } }, cols: 4 },
    // an iPad held sideways in Safari, its toolbar showing: the panel is shorter, the grid scrolls
    { name: "tablet 1024x690", ctx: { viewport: { width: 1024, height: 690 }, deviceScaleFactor: 2 }, cols: 5, scrolls: true },
    { name: "tablet 820x1180", ctx: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }, cols: 5, stacked: true },
    { name: "tablet 768x1024", ctx: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, cols: 5, stacked: true, scrolls: true },
    { name: "tablet 1180x820", ctx: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 }, cols: 5, scrolls: true },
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
    const bad = g.cards.filter((c) => !/^[A-Z][A-Za-z &.]+ \(?\d{1,3}%\)?$/.test(c.label) || c.lines > 1 || c.cut);
    check(!bad.length, `${L}: every tile reads "Name NN%" on one line, its name whole (${bad.slice(0, 3).map((c) => JSON.stringify(c.label)).join(", ")})`);
    check(g.cards.some((c) => /^Large parks \(?\d/.test(c.label)) && g.cards.some((c) => /^Work \(?\d/.test(c.label)), `${L}: the tiles say "Work NN%" and "Large parks NN%"`);
    // the whole city shows in every tile (Bryan, 2026-12-07, on an iPad: "These are not showing the full city"): the
    // drawn blocks' bounds, read off the canvas, lie inside the tile's border box, so neither the canvas edge nor the
    // tile's overflow cuts the city off
    const fit = await page.evaluate(() => [...document.querySelectorAll("#multi .sm[data-k]")].map((e) => {
      const cv = e.querySelector("canvas"), t = e.getBoundingClientRect(), c = cv.getBoundingClientRect(), k = cv.width / c.width;
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return { k: e.dataset.k, empty: true };
      const top = c.top + y0 / k, bot = c.top + (y1 + 1) / k, left = c.left + x0 / k, right = c.left + (x1 + 1) / k;
      return { k: e.dataset.k, out: Math.max(t.top + 1 - top, bot - (t.bottom - 1), t.left + 1 - left, right - (t.right - 1), 0), edge: x0 === 0 || y0 === 0 || x1 === cv.width - 1 || y1 === cv.height - 1 };
    }));
    const unfit = fit.filter((f) => f.empty || f.out > 0.5 || f.edge);
    check(!unfit.length, `${L}: every tile shows the whole city inside its canvas and its border (${unfit.slice(0, 3).map((f) => f.k + (f.empty ? " empty" : " " + f.out.toFixed(1) + "px out" + (f.edge ? ", touches the canvas edge" : ""))).join(", ")})`);
    const cols = new Set(g.cards.map((c) => c.left)).size;
    check(cols === z.cols, `${L}: ${z.cols} columns of tiles (${cols})`);
    if (z.phone) {
      // scrolled to the grid, under the 40 px control bar, four tiles show whole
      await page.evaluate(() => { const r = document.querySelector("#multi .sm[data-k]").getBoundingClientRect(); window.scrollTo(0, scrollY + r.top - 48); });
      await settle(page, 500);
      const whole = await page.evaluate(() => [...document.querySelectorAll("#multi .sm[data-k]")].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 40 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }).length);
      check(whole >= 4, `${L}: four tiles show whole under the control bar (${whole})`);
      await page.evaluate(() => window.scrollTo(0, 0));
    } else if (!z.scrolls) {
      const whole = await page.evaluate(() => [...document.querySelectorAll("#multi .sm[data-k]")].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).length);
      // the grid is sized to fit about 15 maps on one screen (convenience-grid-size-browser-test.mjs holds the fit)
      check(whole >= 15, `${L}: about 15 tiles show at once (${whole})`);
    }
    // one trip's map: its own title in the same place, and its share on one line under it
    await page.locator('#multi .sm[data-k="park50"]').click();
    await settle(page, 500);
    const one = await page.evaluate(() => { const t = document.getElementById("title"), s = document.getElementById("sub"); return { title: t.firstChild.nodeValue.trim(), top: t.getBoundingClientRect().top + scrollY, sub: s.innerText.trim(), subH: s.getBoundingClientRect().height, preview: !!t.querySelector(".early-preview") }; });
    check(one.title === "Who has a Safe and Convenient Way to a Large Park", `${L}: one trip's title (${one.title})`);
    check(/^\d{1,3}% of people are free to not drive$/.test(one.sub) && one.subH <= (z.phone ? 44 : 32), `${L}: its share under the title, one line (two on a phone, where the subtitle wraps) (${one.sub}, ${one.subH}px)`);
    check(one.preview, `${L}: the title keeps its Early preview label`);
    // (an upright tablet's grid sits under the controls and its map beside them, so there the title moves with the layout)
    if (!z.phone && !z.stacked) check(Math.abs(one.top - g.titleTop) < 1, `${L}: the title doesn't move between the grid and one trip (${g.titleTop} to ${one.top})`);
    check(!errors.length, `${L}: no script errors (${errors.slice(0, 2).join("; ")})`);
    await page.close();
  }
  // a link straight to one trip
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(BASE + cm.path + "/?kind=work");
  await page.waitForFunction(() => /% of people are free/.test(document.getElementById("sub").innerText), null, { timeout: 60000 });
  check((await page.$eval("#title", (t) => t.firstChild.nodeValue.trim())) === "Who has a Safe and Convenient Way to Work", "?kind=work: titled \"Who has a Safe and Convenient Way to Work\"");
  const kt = await page.$eval(".keys", (k) => k.innerText);
  check(/% of people free to not drive/i.test(kt) && !/resident/i.test(kt), `?kind=work: the same key, no counts (${kt.replace(/\s+/g, " ").slice(0, 80)})`);
  await page.close();
}

// the grid view's title and subtitle clear the side column's controls on a tablet held upright and on its side, with
// the site header above the tool (an upright iPad squeezed the side column so its Car Ownership switch ran under the
// title; Chromium only, as the layout is CSS)
async function titleClearsControls(browser) {
  for (const [w, h] of [[768, 1024], [820, 1180], [1024, 768], [1366, 768]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(BASE + cm.path + "/");
    await page.waitForFunction(() => document.querySelectorAll("#multi .sm[data-k] .pc").length && document.querySelector("#car-w").children.length, null, { timeout: 60000 });
    await settle(page, 500);
    const r = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const heads = ["title", "sub"].map((id) => document.getElementById(id));
      const ctls = [...document.querySelectorAll(".side .ctl > *, .side .row2 > *, .side .ctl-end, .side .keys")].filter((e) => { const b = box(e); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== "hidden"; });
      const clash = [];
      for (const hd of heads) for (const c of ctls) if (hit(box(hd), box(c))) clash.push(hd.id + "/" + (c.id || c.className || c.tagName));
      const side = document.querySelector(".side");
      return { clash, sideH: Math.round(side.clientHeight), sideNeeds: Math.round(side.scrollHeight) };
    });
    const L = `convenience map grid ${w}x${h}`;
    check(!r.clash.length, `${L}: the title and subtitle clear every control (${r.clash.slice(0, 3).join(", ")})`);
    check(r.sideNeeds <= r.sideH + 1, `${L}: the side column holds its content (${r.sideNeeds}px in ${r.sideH}px)`);
    await page.close();
  }
}
// --tablet-title runs these checks alone, in Chromium
if (process.argv.includes("--tablet-title")) {
  const browser = await chromium.launch();
  await titleClearsControls(browser);
  await browser.close();
  server.close();
  fs.rmSync(DEV_ROUTES, { recursive: true, force: true });
  console.log(`${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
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
async function controlBar(browser, prof, path, query, picks, fits) {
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
    // only the choices on show: a pressed switch hidden in this mode (biking's Streets/Intersections/Both on the walking
    // map) isn't one the bar names
    // an element or option with data-say gives the bar its own short words ("" leaves it out)
    const want = await page.$$eval(picks.join(","), (els) => els.filter((e) => e.offsetParent !== null || e.tagName === "SELECT").map((e) => {
      const o = e.tagName === "SELECT" ? e.options[e.selectedIndex] : null;
      return e.dataset.say != null ? e.dataset.say : o ? (o.dataset.say != null ? o.dataset.say : o.text) : e.textContent.trim();
    }).filter(Boolean));
    for (const w of want) check(bar && bar.text.includes(w), `${prof.label} ${path}: the bar names "${w}" (${bar && bar.text})`);
    // Bryan, 2026-12-07, on the comfort map's bar at phone width: "Make this all fit on a phone better please". The words
    // fit in at most two lines with nothing cut off or spilling past the bar.
    const fit = fits && await page.$eval("#cbar-t", (t) => {
      const lh = parseFloat(getComputedStyle(t).lineHeight) || 15.6, cs = getComputedStyle(t);
      return { w: t.clientWidth, sw: t.scrollWidth, h: t.clientHeight, sh: t.scrollHeight, lines: Math.round(t.scrollHeight / lh), ellipsis: cs.textOverflow === "ellipsis" && cs.whiteSpace === "nowrap", vw: innerWidth };
    });
    if (fits) check(fit.sw <= fit.w + 1 && fit.sh <= fit.h + 1 && fit.lines <= 2 && !fit.ellipsis, `${prof.label} ${path}: the bar's words fit at ${fit.vw} px wide in at most two lines, none cut off (${JSON.stringify(fit)})`);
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

// a tool page's map: a plain wheel turn over it, no Ctrl or Cmd, changes its zoom
async function wheelZooms(browser, prof, path) {
  const page = await browser.newPage(prof.ctx);
  await page.goto(BASE + path + "/");
  await page.waitForFunction(() => { const m = document.querySelector(".maplibregl-map"); return m && m.sfGL && m.sfGL.sfLoaded; }, null, { timeout: 60000 });
  const z0 = await page.$eval(".maplibregl-map", (m) => m.sfGL.getZoom());
  const b = await page.$eval(".maplibregl-map", (m) => { const r = m.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(b.x, b.y);
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -200); await settle(page, 150); }
  await settle(page, 600);
  const z1 = await page.$eval(".maplibregl-map", (m) => m.sfGL.getZoom());
  check(z1 > z0 + 0.1, `${prof.label} ${path}: a plain mouse wheel zooms the map (zoom ${z0.toFixed(2)} to ${z1.toFixed(2)})`);
  await page.close();
}

// The Street Safety map's overlays. On a laptop the Summary Chart heads the right column and the map's buttons sit at
// its foot, both on the one screen, and the chart keeps its place and size whatever tab it shows (Bryan, 2026-12-06:
// "Move this summary chart up to top right and controls to bottom right"). The title is set on
// the map with no card behind it (the same day: "Panel is a little heavyweight"), and covers neither the
// chart nor the map's buttons, on a laptop or a phone.
async function safetyLayout(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  await page.goto(BASE + safety.path + "/");
  await page.waitForFunction(() => { const c = document.querySelector("[data-chart]"); return c && !c.hidden && c.querySelector(".sm-chart-pick option"); }, null, { timeout: 60000 });
  await settle(page, 1500);
  const box = (q) => page.$eval(q, (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
  const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const vw = page.viewportSize().width, vh = page.viewportSize().height;
  const title = await box("[data-maptitle]"), ctrls = await box(".ss .maplibregl-ctrl-top-right"), chart = await box("[data-chart]");
  const look = await page.$eval("[data-maptitle]", (e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, border: s.borderTopWidth + " " + s.borderRightWidth + " " + s.borderBottomWidth + " " + s.borderLeftWidth, shadow: s.boxShadow }; });
  check(look.bg === "rgba(0, 0, 0, 0)" && look.border === "0px 0px 0px 0px" && look.shadow === "none", `${prof.label}: the Street Safety title sits on the map with no card (${JSON.stringify(look)})`);
  check(!overlap(title, ctrls), `${prof.label}: the Street Safety title clears the map's buttons (${JSON.stringify([title, ctrls])})`);
  if (!prof.touch) {
    check(!overlap(title, chart), `${prof.label}: the Street Safety title clears the Summary Chart (${JSON.stringify([title, chart])})`);
    const right = (b) => b.left >= vw / 2 && b.right <= vw;
    check(right(chart) && right(ctrls), `${prof.label}: the Summary Chart and the map's buttons are both in the right column (${JSON.stringify([chart, ctrls])})`);
    check(chart.top < ctrls.top && chart.bottom <= ctrls.top, `${prof.label}: the Summary Chart is above the map's buttons (${JSON.stringify([chart, ctrls])})`);
    check([chart, ctrls].every((b) => b.top >= 0 && b.bottom <= vh), `${prof.label}: the Summary Chart and the map's buttons fit in the ${vw}x${vh} screen (${JSON.stringify([chart, ctrls])})`);
    const tabs = await page.$$eval(".sm-chart-pick option", (o) => o.map((x) => x.value));
    const moved = [];
    for (const t of tabs) {
      await page.selectOption(".sm-chart-pick", t); await settle(page, 300);
      const c = await box("[data-chart]"), k = await box(".ss .maplibregl-ctrl-top-right");
      if (JSON.stringify(c) !== JSON.stringify(chart) || JSON.stringify(k) !== JSON.stringify(ctrls)) moved.push(t);
    }
    // the site header growing after load (the live site's Feedback button arrives late) still leaves the map on the screen
    await page.evaluate(() => { const d = document.createElement("div"); d.style.height = "46px"; document.querySelector(".masthead").appendChild(d); });
    await settle(page, 500);
    const stage = await box("[data-ss]"), k2 = await box(".ss .maplibregl-ctrl-top-right");
    check(stage.bottom <= vh + 1 && k2.bottom <= vh, `${prof.label}: with a taller header the map and its buttons still end on the screen (${JSON.stringify([stage, k2])})`);
    check(tabs.length > 1 && !moved.length, `${prof.label}: no chart tab moves the Summary Chart or the map's buttons (${tabs.length} tabs; moved: ${moved.join(", ") || "none"})`);
  }
  await page.close();
}

// The Summary Chart's bars and its picker (Bryan, 2026-12-07, on the year chart with 2021 picked: "The frame is getting in
// the way of the data. Change the text at bottom to say something 'Click bar to highlight' and if something's
// highlighted, show instead 'x Clear highlight' as a link"; and on the picker: "Make this the same font and inline with
// the title, but underline it and have a clear dropdown indicator"). The picked bar has no frame (the other bars go grey
// instead); the line under the bars says "Click a bar to highlight it", and with a bar picked it is a "× Clear highlight"
// link that clears the pick and the address. The picker is the title's own type, underlined, with a ▾ after it.
async function safetyChartPick(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + safety.path + "/");
  await page.waitForFunction(() => { const c = document.querySelector("[data-chart]"); return c && !c.hidden && c.querySelector(".sm-chart-pick option"); }, null, { timeout: 60000 });
  await settle(page, 800);
  // a phone opens the chart folded to its title row
  if (prof.touch) { const f = page.locator(".sm-chart-fold"); if (await f.isVisible()) { await tapEl(page, prof, f); await settle(page, 600); } }
  await page.waitForFunction(() => document.querySelector('[data-chart] .sm-hit[data-key="2021"]'), null, { timeout: 60000 });
  const L = prof.label;
  // the picker: the title's font, its choice underlined, a ▾ after it, inline with the title on a laptop
  const pk = await page.evaluate(() => {
    const lab = document.querySelector(".sm-chart-label"), face = document.querySelector(".sm-chart-face"), wrap = document.querySelector(".sm-chart-pickwrap");
    if (!lab || !face || !wrap) return null;
    const ls = getComputedStyle(lab), fs = getComputedStyle(face), box = document.querySelector("[data-chart]").getBoundingClientRect();
    const lr = lab.getBoundingClientRect(), fr = face.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    return { same: ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "textTransform"].every((k) => ls[k] === fs[k]), lab: [ls.fontSize, ls.fontWeight], face: [fs.fontSize, fs.fontWeight],
      under: fs.textDecorationLine.includes("underline"), caret: getComputedStyle(wrap, "::after").content, text: face.textContent,
      inline: Math.abs(lr.top - fr.top) < 4 && fr.left > lr.right, fits: wr.right <= box.right + 0.5 && wr.left >= box.left - 0.5 };
  });
  check(pk && pk.same, `${L}: the chart picker is in the title's own font (${JSON.stringify(pk && [pk.lab, pk.face])})`);
  check(pk && pk.under, `${L}: the picker's choice is underlined`);
  check(pk && /▾/.test(pk.caret), `${L}: the picker has a ▾ after its choice (${pk && pk.caret})`);
  check(pk && pk.fits, `${L}: the picker stays inside the chart's box`);
  if (!prof.touch) check(pk && pk.inline, `${L}: the picker sits inline with the title`);
  await page.selectOption(".sm-chart-pick", "by-severity"); await settle(page, 400);
  check(await page.$eval(".sm-chart-face", (e) => e.textContent).catch(() => "") === "By severity", `${L}: picking By severity names it in the title`);
  await page.selectOption(".sm-chart-pick", "by-year"); await settle(page, 400);
  // the bars: the hint, a pick, the clear link
  const hint = () => page.$eval("[data-chart] .sm-chart-hint", (e) => ({ text: e.innerText.trim(), link: !!e.querySelector("button.sm-chart-clear"), shown: !!e.getClientRects().length })).catch(() => null);
  let h = await hint();
  check(h && h.text === "Click a bar to highlight it" && !h.link, `${L}: with nothing picked the chart says "Click a bar to highlight it" (${JSON.stringify(h)})`);
  await tapEl(page, prof, page.locator('.sm-hit[data-key="2021"]'));
  await settle(page, 900);
  if (!prof.touch) await page.mouse.move(5, 300);
  await settle(page, 300);
  check(/years=2021-2021/.test(page.url()), `${L}: picking 2021 puts it in the address (${page.url()})`);
  const on = await page.$eval(".sm-hit.on", (b) => { const s = getComputedStyle(b); return { shadow: s.boxShadow, outline: s.outlineStyle === "none" || parseFloat(s.outlineWidth) === 0, bg: s.backgroundColor, border: parseFloat(s.borderTopWidth) }; }).catch(() => null);
  check(on && on.shadow === "none" && on.outline && on.border === 0 && /rgba\(0, 0, 0, 0\)|transparent/.test(on.bg), `${L}: the picked bar has no frame or box over it (${JSON.stringify(on)})`);
  h = await hint();
  check(h && h.text === "× Clear highlight" && h.link && h.shown, `${L}: with a bar picked the line reads "× Clear highlight" as a link (${JSON.stringify(h)})`);
  if (await page.$("[data-chart] .sm-chart-clear")) await tapEl(page, prof, page.locator("[data-chart] .sm-chart-clear"));
  await settle(page, 900);
  const ons = await page.$$eval("[data-chart] .sm-hit", (b) => [b.filter((x) => x.classList.contains("on")).length, b.length]);
  check(!/years=/.test(page.url()) && (ons[0] === 0 || ons[0] === ons[1]), `${L}: "Clear highlight" clears the pick and the address (${page.url()})`);
  h = await hint();
  check(h && h.text === "Click a bar to highlight it", `${L}: and the line goes back to "Click a bar to highlight it" (${JSON.stringify(h)})`);
  check(!errors.length, `${L} Summary Chart: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

const ONLY_SAFETY = process.argv.includes("--street-safety");
if (ONLY_SAFETY) process.argv.splice(process.argv.indexOf("--street-safety"), 1);
// the comfort map at its longest bar: biking, the traffic view (named, unlike the default comfort score), the longest time
const COMFORT_BAR_Q = "?mode=bike&top=traffic&t=pm";
const ONLY_COMFORT = process.argv.includes("--comfort"); // the comfort map's checks alone
if (ONLY_COMFORT) process.argv.splice(process.argv.indexOf("--comfort"), 1);
const ONLY_TITLES = process.argv.includes("--map-titles"); // the map title and Reset checks alone, in Chromium
if (ONLY_TITLES) process.argv.splice(process.argv.indexOf("--map-titles"), 1, "chromium");
const ONLY_GRID = process.argv.includes("--grid"); // the grid of small maps' checks alone, in Chromium
if (ONLY_GRID) process.argv.splice(process.argv.indexOf("--grid"), 1, "chromium");
// OKLab of a CSS rgb() colour: okLab gives [L, a, b], okL its lightness and okH its hue in degrees
function okLab(css) {
  const [r, g, b] = css.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const okL = (css) => okLab(css)[0];
const okH = (css) => { const [, a, b] = okLab(css); return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360; };
// Walking draws the intersections alone, biking the streets and intersections (Bryan, 2026-12-06: "On walking mode,
// all the streets are basically fine, so they're useless information. Just show intersections and don't show
// streets"), and the mode survives the URL.
async function comfortWalkCorners(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const drawn = () => page.evaluate(async () => {
    const map = document.getElementById("map").sfGL;
    map.jumpTo({ center: [-122.4194, 37.7599], zoom: 15.5 });
    await new Promise((ok) => map.once("idle", ok));
    const n = (id) => (map.getLayoutProperty(id, "visibility") === "none" ? 0 : map.queryRenderedFeatures({ layers: [id] }).length);
    return { walk: n("walk"), bike: n("bike"), corners: n("corners"), menu: !document.getElementById("lay").hidden && document.getElementById("lay").getBoundingClientRect().height > 0 };
  });
  for (const m of ["walk", "bike"]) {
    // (biking opens on Streets, so the link names Both to see the two drawn together)
    await page.goto(BASE + comfort.path + "/?mode=" + m + (m === "bike" ? "&lay=both" : ""));
    await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
    const r = await drawn();
    if (m === "walk") check(r.walk === 0 && r.bike === 0 && r.corners > 0 && !r.menu, `${prof.label}: walking draws intersections only, no streets, no Map menu (${r.walk} blocks, ${r.corners} corners)`);
    else check(r.bike > 0 && r.corners > 0 && r.menu, `${prof.label}: biking draws streets and intersections (${r.bike} blocks, ${r.corners} corners)`);
    if (m === "bike") {
      // biking's corners: 1.3 times their old radius (5.25 px at zoom 15, the old Balanced style), above the street lines
      const z = await page.evaluate(async () => {
        const map = document.getElementById("map").sfGL, ids = map.getStyle().layers.map((l) => l.id);
        map.jumpTo({ zoom: 15 });
        await new Promise((ok) => map.once("idle", ok));
        const f = map.queryRenderedFeatures({ layers: ["corners"] }).find((x) => x.properties.b >= 0 && x.properties.st !== 1);
        return { r: f ? f.layer.paint["circle-radius"] : null, above: ids.indexOf("corners") > ids.indexOf("bike") };
      });
      check(z.r >= 1.25 * 5.25 - 0.01 && z.above, `${prof.label}: biking's corners are 1.25 times their old size or more at zoom 15 (${z.r} px) and above the streets`);
    }
    check(new URL(page.url()).searchParams.get("mode") === (m === "walk" ? null : "bike") || new URL(page.url()).searchParams.get("mode") === m, `${prof.label}: the mode stays in the URL (${page.url()})`);
  }
  // biking's Streets / Intersections / Both switch: three buttons, each drawing what it names, in the URL
  const opts = await page.$$eval("#lay button", (b) => b.map((x) => x.textContent.trim()));
  check(opts.join("|") === "Streets|Intersections|Both", `${prof.label}: biking's switch is Streets, Intersections, Both (${opts.join(", ")})`);
  for (const [lay, want] of [["streets", [true, false]], ["corners", [false, true]], ["both", [true, true]]]) {
    await tapEl(page, prof, page.locator(`#lay button[data-lay="${lay}"]`));
    await settle(page, 500);
    const r = await drawn();
    check((r.bike > 0) === want[0] && (r.corners > 0) === want[1], `${prof.label}: ${lay} draws ${r.bike} blocks and ${r.corners} corners`);
    check((new URL(page.url()).searchParams.get("lay") || "streets") === lay, `${prof.label}: ${lay} is in the URL, Streets being the default (${page.url()})`);
  }
  // on a phone the switch covers neither the map's title nor the key
  const ov = await page.evaluate(() => {
    const a = document.getElementById("lay").getBoundingClientRect();
    return ["maptitle", "scale"].map((id) => { const e = document.getElementById(id); if (!e) return 0; const b = e.getBoundingClientRect(); return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)); });
  });
  check(ov.every((x) => x === 0), `${prof.label}: the switch overlaps neither the map title nor the key (${ov.join(", ")})`);
  check(!errors.length, `${prof.label} comfort walk/bike: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

async function comfortScale(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + comfort.path + "/?mode=bike");
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  const legend = () => page.evaluate(() => ({
    cells: [...document.querySelectorAll("#scale .sk-c")].map((e) => getComputedStyle(e).backgroundColor),
    counts: document.querySelectorAll("#scale .sk-n, #scale .sk-h").length,
    scale: document.getElementById("scale").innerText,
    text: document.querySelector(".keys").innerText,
  }));
  let L = await legend();
  check(await page.$eval("#scale", (e) => e.classList.contains("seq-key")), `${prof.label}: the comfort scale is the site's sequential key (src/seq-key.mjs)`);
  // the key draws one cell per class, in the colours the map's biking lines use, in order (the classes and colours
  // themselves are held by comfort-scale-test.mjs)
  const lineCols = await page.evaluate(() => { const e = document.getElementById("map").sfGL.getPaintProperty("bike", "line-color"); const flat = JSON.stringify(e); return [...new Set(flat.match(/#[0-9a-f]{6}/gi) || [])]; });
  const rgb = (h) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
  check(L.cells.length >= 6 && L.cells.every((c) => lineCols.map(rgb).includes(c)), `${prof.label}: the key's colours are the map's own (${L.cells.join(" ")})`);
  // Bryan, 2026-12-06: "No need to show number of blocks or corners in the distribution on the % comfortable slider.
  // Also no need to show the 'show' part"
  const bare = (l) => l.counts === 0 && !/Show|Blocks|Corners|\d+(\.\d)?k\b/.test(l.scale);
  check(bare(L), `${prof.label}: the scale has no block or corner counts and no "Show" label (${L.scale.replace(/\s+/g, " ")})`);
  check(!/stair/i.test(L.text), `${prof.label}: no stairway entry on the biking map`);
  // Bryan, 2026-12-06: "Drop the corner, signal, not scored legend. Just show one legend item for intersection."
  const ck = await page.$$eval("#key-corners li", (e) => e.map((x) => x.textContent.trim()));
  check(ck.filter((x) => x === "Intersection").length === 1 && !/Not scored|Signal/.test(L.text), `${prof.label}: one legend item for intersections, no Signal or Not scored (${ck.join(", ")})`);
  // the slider, from the keyboard: up until the level is 70%; streets under it stay drawn, in grey, under the rest
  const shares = () => page.evaluate(async () => {
    const map = document.getElementById("map").sfGL;
    map.jumpTo({ center: [-122.44, 37.76], zoom: 12 });
    await new Promise((ok) => map.once("idle", ok));
    return { b: map.queryRenderedFeatures({ layers: ["bike"] }).map((f) => f.properties.s), c: map.queryRenderedFeatures({ layers: ["corners"] }).map((f) => f.properties.b) };
  });
  const before = await shares();
  check(before.b.some((s) => s < 700), `${prof.label}: at first the map draws blocks under 70%`);
  await page.focus("#lvl");
  // the slider's own text, since the URL is written 300 ms after a change and a press can land before it
  for (let k = 0; k < 10 && (await page.$eval("#lvl", (e) => e.getAttribute("aria-valuetext"))) !== "70% or more"; k++) { await page.keyboard.press("ArrowRight"); await settle(page, 300); }
  await settle(page, 600);
  const after = await shares();
  check(after.b.length > 0 && after.b.some((s) => s >= 700), `${prof.label}: at 70% the map still draws the blocks at 70% or more (${after.b.length} drawn)`);
  check(new URL(page.url()).searchParams.get("min") === "70", `${prof.label}: the level is in the URL (${page.url()})`);
  check((await page.$eval("#lvl", (e) => e.getAttribute("aria-valuetext"))) === "70% or more", `${prof.label}: the slider says what it shows`);
  // walking: still no counts
  await tapEl(page, prof, page.locator("#m-walk"));
  await settle(page, 600);
  L = await legend();
  check(bare(L), `${prof.label}: walking, the scale has no counts either (${L.scale.replace(/\s+/g, " ")})`);
  check(!errors.length, `${prof.label} comfort scale: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// A picked corner draws one rating per street crossed (Bryan, 2026-12-06: "Why do we still have left turn and
// straight through ratings? It's too complicated? I requested just to show one intersection rating for each
// roadway"): every mark is a two-point bar, and no left, right or straight-through move anywhere on the page.
// The UX review of 2026-12-06: the share prints once, in the panel, not on the bars; every bar is labelled with the
// street it crosses; the panel shows no internal node id.
// The crossings (Bryan, 2026-12-06: "The crossing details are a disorganized mess. Please update the UX show the %
// shows up there, plus reasons why when expanded"): one row per street crossed, collapsed to its name and one share,
// the hardest first, each opening (a native details) to label and value lines for the control, traffic, lanes and
// speed, hidden until opened.
async function comfortCornerRatings(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  for (const mode of ["bike", "walk"]) {
    // biking opens on Streets alone (Bryan, 2026-12-07), so its corners are asked for with lay=both
    await page.goto(BASE + comfort.path + `/?mode=${mode}${mode === "bike" ? "&lay=both" : ""}&z=16.5&lat=37.76330&lng=-122.42190`);   // Valencia and 17th
    await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
    await settle(page, 800);
    const k = await page.evaluate(() => {
      const map = document.getElementById("map").sfGL, c = map.project(map.getCenter());
      const f = map.queryRenderedFeatures({ layers: ["corners"] }).filter((x) => x.properties.k != null);
      f.sort((a, b) => { const d = (x) => { const p = map.project(x.geometry.coordinates); return Math.hypot(p.x - c.x, p.y - c.y); }; return d(a) - d(b); });
      return f.length ? f[0].properties.k : null;
    });
    check(k != null, `${prof.label} ${mode}: a corner at Valencia and 17th to pick`);
    if (k == null) continue;
    await page.goto(BASE + comfort.path + `/?mode=${mode}&corner=${k}`);
    await page.waitForFunction(() => document.querySelectorAll("#panel details.xing").length > 0, null, { timeout: 30000 }).catch(() => {});
    await settle(page, 1200);
    const r = await page.evaluate(() => {
      const F = document.getElementById("map").sfGL.getSource("moves").serialize().data.features;
      const xs = [...document.querySelectorAll("#panel details.xing")].map((d) => {
        const sm = d.querySelector("summary"), dl = d.querySelector(".rs");
        return { name: sm.querySelector(".xn").textContent, sum: sm.textContent, open: d.open, hard: d.classList.contains("hard"),
          shown: !!(dl && (dl.checkVisibility ? dl.checkVisibility() : dl.getClientRects().length)), labels: [...d.querySelectorAll(".rs > details > summary > span:first-child, .rs > .fx3 > .fl")].map((e) => e.textContent) };
      });
      return { lines: F.filter((f) => f.geometry.type === "LineString").map((f) => f.geometry.coordinates.length),
        labs: F.filter((f) => f.geometry.type === "Point").map((f) => f.properties.t), xs,
        panel: document.getElementById("panel").textContent, keys: document.querySelector(".keys").textContent };
    });
    const names = r.xs.map((x) => x.name), pcts = (t) => (t.match(/\d+%/g) || []).length;
    check(r.lines.length > 0 && r.lines.every((n) => n === 2), `${prof.label} ${mode}: every mark at the corner is a bar, no arrows or turn paths (${r.lines.join(",")})`);
    check(names.length > 1 && new Set(names).size === names.length, `${prof.label} ${mode}: the panel has one row per street crossed (${names.join(" | ")})`);
    // the share once: in the panel, never on a bar's label
    // every bar labelled with the street it crosses
    // no text on the map (Bryan, 2026-12-07: "Don't bother showing labels on the map"): the panel names each crossing
    check(r.labs.length === 0, `${prof.label} ${mode}: the bars carry no labels (${r.labs.join(" | ")})`);
    check(!/\bnode\s*\d/i.test(r.panel), `${prof.label} ${mode}: the panel shows no internal node id`);
    check(r.xs.every((x) => pcts(x.sum) <= 1) && r.xs.some((x) => pcts(x.sum) === 1), `${prof.label} ${mode}: each collapsed row shows one share (${r.xs.map((x) => x.sum).join(" | ")})`);
    check(!/Riding across|walking along/.test(r.panel), `${prof.label} ${mode}: no "Riding across X, along Y" prose`);
    check(r.xs.every((x) => !x.open && !x.shown), `${prof.label} ${mode}: every row's reasons are hidden until it is opened`);
    check(r.xs.every((x) => ["Control", "Traffic", "Lanes", "Speed"].every((l) => x.labels.includes(l))), `${prof.label} ${mode}: each row's reasons name the control, traffic, lanes and speed (${r.xs.map((x) => x.labels.join("/")).join(" | ")})`);
    const shares = r.xs.map((x) => (x.sum.match(/(\d+)%/) || [])[1]).map((v) => (v == null ? Infinity : +v));
    check(r.xs.length > 0 && (r.xs[0].hard ? shares[0] === Math.min(...shares) : shares[0] === Infinity), `${prof.label} ${mode}: the hardest crossing comes first (${shares.join(",")})`);
    // opened, a row shows its reasons
    await tapEl(page, prof, page.locator("#panel details.xing > summary").first());
    const opened = await page.evaluate(() => { const d = document.querySelector("#panel details.xing"); const dl = d.querySelector(".rs"); return d.open && (dl.checkVisibility ? dl.checkVisibility() : true) && dl.getBoundingClientRect().height > 20; });
    check(opened, `${prof.label} ${mode}: a tapped row opens to its reasons`);
    check(!/Left from|Right from|Straight along|left turn/i.test(r.panel + r.keys), `${prof.label} ${mode}: no left-turn or straight-through entries in the panel or the legend`);
  }
  check(!errors.length, `${prof.label} comfort corner: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// The corner panel at Broadway and Stockton, a signal (Bryan, 2026-12-07):
//   - "Can you show how each factor changes the comfort score?", then "Integrate this into the reasons below" and "No
//     need for long explanatory text. If user clicks on each row, they get more details": an opened crossing lists a
//     best case, then each factor's row with the points it takes off, adding up to the crossing's share; a factor's row
//     opens to its detail, and no explanatory paragraph sits in the panel.
//   - "Say "Detailed Reasons" And drop the explanatory text. And simply say "Crossing Broadway" and "Crossing Stockton"
//     and when you click one or hover, it highlights on the map", with no labels on the map: the hovered or opened
//     row's bars draw in the highlight layer, above the corners, and no symbol layer draws the corner's bars.
//   - "Show all traffic numbers in terms of cars a minute": no "an hour" in the panel or the traffic key.
//   - "show a footnote on the how many seniors won't make it fraction": the older walkers row's marker opens a note
//     that says how it is worked out and links its sources.
function cornerAt(a, b) {
  const D = nodePath.join(HERE, "..", "data", "comfort-map"), rd = (...p) => JSON.parse(fs.readFileSync(nodePath.join(D, ...p), "utf8"));
  const c = rd("corners.json"), tiles = rd("blocks.json").tiles, S = rd("strings.json").s, cache = {};
  for (let k = 0; k < c.node.length; k++) {
    const t = tiles[c.ct[k]], cd = ((cache[t] ||= rd("tiles", t + ".json")).c || {})[String(c.node[k])];
    if (!cd) continue;
    const ns = new Set(cd.r.flatMap((r) => [S[r[0]], S[r[1]]]));
    if (ns.has(a) && ns.has(b)) return k;
  }
  return null;
}
// Bryan, 2026-12-07, on the crossing's factor rows: "Please keep that in right column and add a middle column that says
// traffic changes, lane changes". Broadway & Stockton walking, Crossing Broadway: Lanes reads "4 lanes" in the middle
// and −11 on the right; every factor row has three columns, side by side, inside the panel at this width.
async function comfortFactorColumns(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  // the corner nearest Broadway & Stockton, from the corner file's delta-coded points (1e-5 degrees)
  const P = JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "comfort-map", "corners.json"), "utf8")).pts;
  const near = [];
  for (let i = 0, x = 0, y = 0; i < P.length; i += 2) { x += P[i]; y += P[i + 1]; near.push([Math.hypot(x / 1e5 + 122.4078, y / 1e5 - 37.7977), i / 2]); }
  near.sort((a, b) => a[0] - b[0]);
  let k = -1;
  for (const [, c] of near.slice(0, 8)) {   // the nearest few corners, until the panel names Broadway & Stockton
    await page.goto(BASE + comfort.path + `/?mode=walk&corner=${c}`);
    await page.waitForFunction(() => document.querySelectorAll("#panel details.xing").length > 0, null, { timeout: 60000 }).catch(() => {});
    if (/^Broadway & Stockton St$/.test(await page.$eval("#panel h3", (e) => e.textContent).catch(() => ""))) { k = c; break; }
  }
  check(k >= 0, `${prof.label}: a corner panel for Broadway & Stockton St`);
  await settle(page, 800);
  const xing = page.locator("#panel details.xing").filter({ has: page.locator(".xn", { hasText: /^Crossing Broadway$|^Broadway$/ }) }).first();
  check(await xing.count() > 0, `${prof.label}: corner ${k} has a Broadway crossing (${(await page.textContent("#panel")).slice(0, 80)})`);
  if (await xing.count()) {
    if (!(await xing.evaluate((d) => d.open))) await tapEl(page, prof, xing.locator(":scope > summary"));
    await settle(page, 300);
    const rows = await xing.evaluate((d) => [...d.querySelectorAll(".rs > .fx3")].map((r) => {
      const c = [...r.children].filter((e) => e.tagName === "SPAN"), b = c.map((e) => e.getBoundingClientRect());
      return { cols: c.map((e) => e.className), text: c.map((e) => e.textContent), box: b.map((q) => [Math.round(q.left), Math.round(q.right), Math.round(q.top)]) };
    }));
    const panelR = await xing.evaluate((e) => Math.round(e.getBoundingClientRect().right));
    check(rows.length >= 3 && rows.every((r) => r.cols.join() === "fl,fv,pt"), `${prof.label}: every factor row has three columns, factor, value, points (${rows.map((r) => r.cols.join("/")).join(" ")})`);
    check(rows.every((r) => r.box[0][1] <= r.box[1][0] && r.box[1][1] <= r.box[2][0] + 1 && r.box[2][1] <= panelR + 1), `${prof.label}: the three columns sit side by side inside the panel (${JSON.stringify(rows.map((r) => r.box))})`);
    const lanes = rows.find((r) => r.text[0] === "Lanes");
    check(lanes && /\b4 lanes\b/.test(lanes.text[1]) && lanes.text[2] === "\u221211", `${prof.label}: Broadway & Stockton walking: Lanes, 4 lanes, −11 (${lanes && lanes.text.join(" | ")})`);
    const tr = rows.find((r) => r.text[0] === "Traffic");
    check(tr && /cars a minute/.test(tr.text[1]) && /^\u2212\d+$/.test(tr.text[2]), `${prof.label}: the Traffic row gives cars a minute in the middle and its points on the right (${tr && tr.text.join(" | ")})`);
  }
  check(!errors.length, `${prof.label} factor columns: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

async function comfortCornerPanel(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const k = cornerAt("BROADWAY", "STOCKTON ST");
  check(k != null, `${prof.label}: the data has Broadway and Stockton`);
  await page.goto(BASE + comfort.path + `/?corner=${k}&ctx=vph`);
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  await page.waitForFunction(() => document.querySelectorAll("#panel details.xing").length > 0, null, { timeout: 30000 }).catch(() => {});
  await settle(page, 1000);
  const r = await page.evaluate(() => {
    const map = document.getElementById("map").sfGL, P = document.getElementById("panel");
    const h2 = [...P.querySelectorAll("h2")].find((e) => e.textContent === "Detailed Reasons");
    const order = map.getStyle().layers.map((l) => l.id);
    return { h2: !!h2, next: h2 && h2.nextElementSibling ? h2.nextElementSibling.tagName : null,
      rows: [...P.querySelectorAll("details.xing .xn")].map((e) => e.textContent), top: (P.querySelector("details.xing .xv") || {}).textContent,
      paras: [...P.querySelectorAll(".rs p")].filter((p) => p.checkVisibility ? p.checkVisibility() : p.offsetHeight).length,
      sym: map.getStyle().layers.filter((l) => l.source === "moves" && l.type === "symbol").map((l) => l.id),
      hlAbove: order.indexOf("xhl") > order.indexOf("corners") && order.indexOf("corners") >= 0,
      text: P.textContent + " " + (document.getElementById("tkey") || {}).textContent };
  });
  check(r.h2 && r.next === "DETAILS", `${prof.label}: "Detailed Reasons" heads the crossings, with no text before them (${r.next})`);
  check(r.rows.includes("Crossing Broadway") && r.rows.includes("Crossing Stockton") && r.rows.every((t) => /^Crossing /.test(t)), `${prof.label}: each row reads "Crossing <street>" (${r.rows.join(" | ")})`);
  check(!r.sym.length, `${prof.label}: no text layer on the corner's bars (${r.sym.join(", ")})`);
  check(r.hlAbove, `${prof.label}: the highlight layer draws above the corners`);
  check(/\d cars a minute/.test(r.text) && !/an hour/.test(r.text), `${prof.label}: traffic reads in cars a minute, never an hour`);
  check(!/Points each factor/.test(r.text) && r.paras === 0, `${prof.label}: no explanatory paragraph about the points`);
  // hovered (mouse) or opened (tap), a row lights its bars on the map
  const row = page.locator("#panel details.xing > summary").first();
  if (prof.touch) await tapEl(page, prof, row); else { await row.scrollIntoViewIfNeeded(); await row.hover(); }
  await settle(page, 300);
  const lit = await page.evaluate(() => document.getElementById("map").sfGL.getSource("xhl").serialize().data.features.length);
  check(lit > 0, `${prof.label}: ${prof.touch ? "tapping" : "hovering"} a crossing highlights it on the map (${lit} bars)`);
  if (!prof.touch) await tapEl(page, prof, row);
  // the opened crossing: best case, then a factor per row with its points, adding up to the crossing's share
  // each row: [factor, points, kind, value]; the best case is a details, every other row three columns
  const f = await page.evaluate(() => [...document.querySelectorAll("#panel details.xing[open] .rs > *")].map((e) => {
    if (e.tagName === "DETAILS") { const sp = e.querySelectorAll("summary > span"); return [sp[0].textContent, sp[1].textContent, "DETAILS", ""]; }
    const q = (c) => (e.querySelector(c) || {}).textContent || "";
    return [q(".fl"), q(".pt"), "ROW", q(".fv")];
  }));
  const num = (t) => +String(t).replace(/[^\d]/g, "") * (/\u2212/.test(t) ? -1 : 1);
  const best = f.find((x) => x[0] === "Best case"), pts = f.filter((x) => x[2] === "ROW" && x[1]);
  check(!!best && /^\d+%$/.test(best[1]), `${prof.label}: the opened crossing starts from its best case (${best && best[1]})`);
  check(pts.length >= 2 && pts.every((x) => /^[\u2212+]\d+$/.test(x[1])) && pts.some((x) => x[0] === "Traffic"), `${prof.label}: each factor's row prints its points (${pts.map((x) => x.join(" ")).join(" | ")})`);
  check(best && Math.abs(num(best[1]) + pts.reduce((t, x) => t + num(x[1]), 0) - parseInt(r.top)) <= 1, `${prof.label}: the points add up to the crossing's share (${r.top})`);
  // the middle column says what the factor is at this crossing
  const trow = f.find((x) => x[0] === "Traffic");
  check(trow && /cars a minute/.test(trow[3]), `${prof.label}: the Traffic row's middle column gives its figure in cars a minute (${trow && trow.join(", ")})`);
  // the older walkers footnote, in the walk time row's middle column
  const btn = page.locator("#panel details.xing[open] sup.fn > button").first();
  check(await btn.count() > 0, `${prof.label}: the older walkers row has a footnote marker`);
  if (await btn.count()) {
    await tapEl(page, prof, btn);
    await settle(page, 300);
    const note = await page.evaluate(() => { const e = document.querySelector(".fn-pop"); const b = e && e.getBoundingClientRect();
      return e ? { text: e.textContent, shown: !!(b && b.width > 0 && b.height > 0) && (!e.hasAttribute("popover") || e.matches(":popover-open")),
        links: [...e.querySelectorAll("a")].map((a) => a.href), inView: b.left >= 0 && b.right <= innerWidth } : null; });
    check(note && note.shown && note.inView && /Modelled, not measured/.test(note.text) && /\d+ ft, \d+% would still be in the street/.test(note.text),
      `${prof.label}: the footnote opens, in view, with this crossing's width and share (${note ? note.text.slice(0, 60) : "none"})`);
    check(note && ["sfcta.org", "sciencedaily.com", "data.census.gov"].every((h) => note.links.some((u) => u.includes(h))), `${prof.label}: the footnote links its sources`);
  }
  check(!errors.length, `${prof.label} corner panel: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// A story step with panel: true (Bryan, 2026-12-07, on the Part 1 story's Broadway and Stockton card: "I was
// expecting the full interface with the details panel and street view"): on a laptop the corner's panel shows beside the
// map, with street imagery and the hardest crossing's reasons open, and the corner sits clear of it; the next step without panel hides it.
// On a phone the panel stays hidden, so it never covers the map.
async function comfortStoryPanel(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + comfort.path + "/?story");
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  const pt = [-122.40864, 37.79766];
  const send = (state) => page.evaluate((state) => new Promise((ok) => {
    const on = (e) => { if (e.data && e.data.type === "sfworks:comfort-idle") { removeEventListener("message", on); ok(); } };
    addEventListener("message", on);
    window.postMessage({ type: "sfworks:comfort-state", state, pad: { top: 8, right: 8, bottom: 8, left: innerWidth > 760 ? 420 : 8 }, duration: 0 }, "*");
  }), state);
  await send({ mode: "walk", d: 3, corner: pt, camera: { center: pt, zoom: 17 }, panel: true });
  await page.waitForFunction(() => document.querySelectorAll("#panel details.xing").length > 0 || innerWidth <= 760, null, { timeout: 30000 }).catch(() => {});
  await settle(page, 800);
  const r = await page.evaluate((pt) => {
    const P = document.getElementById("panel"), b = P.getBoundingClientRect(), map = document.getElementById("map").sfGL, c = map.project(pt);
    return { wide: innerWidth > 760, shown: getComputedStyle(P).display !== "none" && b.width > 0, left: b.left, x: c.x,
      h2: [...P.querySelectorAll("h2")].map((e) => e.textContent), rows: P.querySelectorAll("details.xing").length,
      open: !!P.querySelector("details.xing.hard[open], details.xing:first-of-type[open]") && P.querySelectorAll("details.xing[open] .rs details.fxr").length > 0 };
  }, pt);
  if (r.wide) {
    check(r.shown && r.h2.includes("Detailed Reasons") && r.h2.includes("Street imagery") && r.rows > 0, `${prof.label}: a story step with panel shows the corner's panel, reasons and imagery (${r.h2.join(" | ")})`);
    check(r.open, `${prof.label}: the story panel opens the hardest crossing's reasons, with their points ("expanded with street view and detailed score reasons")`);
    check(r.x < r.left - 20, `${prof.label}: the corner sits clear of the story panel (corner at ${Math.round(r.x)}, panel from ${Math.round(r.left)})`);
  } else {
    check(!r.shown, `${prof.label}: on a phone the story panel stays hidden`);
  }
  await send({ mode: "walk", d: 3 });
  await settle(page, 300);
  const hid = await page.evaluate(() => getComputedStyle(document.getElementById("panel")).display === "none");
  check(hid, `${prof.label}: a step without panel hides it again`);
  check(!errors.length, `${prof.label} story panel: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// Advanced on the comfort map (Bryan, 2026-12-07: "in the advanced options make it possible to highlight a specific list
// of streets" and "move Advanced options below the layers"): with the map drawing streets only, Advanced shows below
// Layers, its corner sliders hidden, and its street list narrows the map to those streets and goes into the URL.
async function comfortAdvancedStreets(browser, prof) {
  const page = await browser.newPage(prof.ctx);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + comfort.path + "/?mode=bike");
  await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
  const r = await page.evaluate(() => { const c = document.getElementById("cstyle"), l = document.getElementById("ctx");
    return { lay: (document.querySelector('#lay button[aria-pressed="true"]') || {}).textContent, hidden: c.hidden, below: !!(l.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING),
      shown: [...c.querySelectorAll("label")].filter((x) => !x.hidden).map((x) => x.querySelector("span").textContent) }; });
  check(r.lay === "Streets" && !r.hidden && r.below, `${prof.label}: with the map on Streets, Advanced shows below Layers (hidden ${r.hidden}, below ${r.below})`);
  check(r.shown.includes("Highlight these streets") && !r.shown.includes("Dot size"), `${prof.label}: Advanced offers the street list and no corner sliders on Streets (${r.shown.join(", ")})`);
  await tapEl(page, prof, page.locator("#adv > summary"));
  await page.locator("#adv-streets").fill("Valencia St, 17th St");
  await page.locator("#adv-streets").press("Enter");
  await page.locator("#adv-streets").blur();
  await settle(page, 1200);
  const q = await page.evaluate(() => ({ url: location.search, f: JSON.stringify(document.getElementById("map").sfGL.getFilter("bike")) }));
  check(/streets=VALENCIA\+ST,17TH\+ST/.test(q.url) && /"in"/.test(q.f || ""), `${prof.label}: the street list narrows the map and goes into the URL (${q.url})`);
  check(!errors.length, `${prof.label} Advanced streets: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// Street imagery (Bryan, 2026-12-06: "No, not useful. Please go back to old implementation and show the date on the
// imagery"): with every photo's date set to 2015, and again to 2025, the panel shows the Mapillary photo with its
// capture date over the image, and no Google Street View link anywhere; picking another photo changes the date.
async function comfortStreetView(browser, prof) {
  for (const [day, want] of [["2015-06-01", "Jun 1, 2015"], ["2025-03-14", "Mar 14, 2025"]]) {
    const page = await browser.newPage(prof.ctx);
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/comfort-map/tiles/*.json", async (route) => {
      const res = await route.fetch(), j = await res.json();
      for (const b of Object.values(j.b || {})) for (const sm of b.m || []) for (const im of sm[2] || []) im[1] = day;
      for (const c of Object.values(j.c || {})) for (const [n, im] of (c.m || []).entries()) im[1] = n === 1 ? "2024-02-09" : day;
      await route.fulfill({ response: res, json: j });
    });
    await page.goto(BASE + comfort.path + "/?z=16.5&lat=37.76330&lng=-122.42190");
    await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
    await settle(page, 800);
    const k = await page.evaluate(() => { const f = document.getElementById("map").sfGL.queryRenderedFeatures({ layers: ["corners"] }).filter((x) => x.properties.k != null); return f.length ? f[0].properties.k : null; });
    await page.goto(BASE + comfort.path + `/?corner=${k}`);
    await page.waitForFunction(() => /Street imagery/.test(document.getElementById("panel").textContent), null, { timeout: 30000 }).catch(() => {});
    const r = await page.evaluate(() => {
      const f = document.querySelector("#panel .mly-f"), d = f && f.querySelector(".mly-d"), fr = f && f.querySelector("iframe");
      const db = d && d.getBoundingClientRect(), fb = fr && fr.getBoundingClientRect();
      return { frame: !!fr, date: d ? d.textContent : "", over: !!(db && fb && db.left >= fb.left && db.right <= fb.right && db.top >= fb.top && db.bottom <= fb.bottom && db.width > 0),
        gsv: !!document.querySelector('#panel a[href*="google.com/maps"], #gsv-open') || /Street View/i.test(document.getElementById("panel").textContent),
        text: document.getElementById("panel").textContent, more: document.querySelectorAll("#panel .mly-b").length };
    });
    if (/No image within/.test(r.text)) { check(false, `${prof.label}: corner ${k} has no photos to test street imagery on`); await page.close(); continue; }
    check(r.frame && !r.gsv, `${prof.label}: a ${day.slice(0, 4)} photo is shown, with no Google Street View link`);
    check(r.over && r.date.includes(want), `${prof.label}: the photo's date is on the image (${r.date})`);
    if (r.more > 1) {
      await tapEl(page, prof, page.locator("#panel .mly-b").nth(1));
      const d2 = await page.evaluate(() => document.querySelector("#panel .mly-d").textContent);
      check(d2.includes("Feb 9, 2024"), `${prof.label}: picking another photo shows its date (${d2})`);
    }
    check(!errors.length, `${prof.label} street imagery: no script errors (${errors.slice(0, 2).join("; ")})`);
    await page.close();
  }
}

// The site's map title (Bryan, 2026-12-06: "Remove the right panel so the map has more room. Move share button
// elsewhere, move the 'Walking and Biking Comfort Map' to the top of the map -- make that standard for all maps to put
// the title bigger and in the map itself"): on every full-screen map tool, at a laptop's and a phone's size, the h1
// sits inside the map's box, Share sits in its top right corner, nothing stands to the right of the map, and the h1 is at least
// 20 px on a laptop. The page-layout map tools (Street Roles, the Muni planner by budget and Upgrade a Bus Line) keep
// their columns of figures beside the map, so for them only the title's place is checked.
// And on each of them the map's Reset button shows whole: inside the map and the window, its word not cut off (the
// Rush-Hour Traffic map's Reset was clipped at the right edge, a button narrower than its word).
async function mapTitles(browser) {
  for (const [m, full] of [[comfort, true], [sideStreet, true], [safety, true], [roles, false], [planner, false], [optimizer, false]]) {
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.goto(BASE + m.path + "/");
      await page.waitForSelector(".glmap canvas, #map canvas", { timeout: 60000 }).catch(() => {});
      await settle(page, 1500);
      const r = await page.evaluate(() => {
        const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
        const h1 = document.querySelector("h1"), t = h1 && h1.closest(".map-title");
        const map = t && t.parentNode.querySelector(".glmap, #map") || document.getElementById("map");
        const reset = document.querySelector(".sf-reset button");
        const share = document.querySelector(".map-title #share, .map-title [data-share-open]");
        const site = document.body.hasAttribute("data-site-tool"), hshare = document.querySelector("header.masthead [data-share-open]");
        return { h1: box(h1), map: box(map), share: box(share), site, hshare: box(hshare), font: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0, vw: document.documentElement.clientWidth,
          inTitle: !!t, reset: box(reset), resetCut: reset ? reset.scrollWidth - reset.clientWidth : 99,
          fig: box(document.querySelector(".fig")), src: box(document.getElementById("src")),
          num: box(document.getElementById("fig")), cap: box(document.getElementById("figt")),
          zoom: box(t && t.parentNode.querySelector(".maplibregl-ctrl-zoom-in")),
          pick: box(document.querySelector(".op-pick")),
          hint: !!(t && [...t.querySelectorAll(".map-hint")].some((e) => e.offsetParent)) };
      });
      const L = `${m.path} at ${w}x${h}`;
      check(r.inTitle && r.h1 && r.map && r.h1.l >= r.map.l - 1 && r.h1.r <= r.map.r + 1 && r.h1.t >= r.map.t - 1 && r.h1.b <= r.map.b + 1,
        `${L}: the h1 sits inside the map's box (h1 ${JSON.stringify(r.h1)}, map ${JSON.stringify(r.map)})`);
      if (full) check(r.map && r.map.r >= r.vw - 1, `${L}: no column to the right of the map (map ends at ${r.map && r.map.r}, page ${r.vw})`);
      check(r.reset && r.map && r.reset.l >= r.map.l && r.reset.r <= Math.min(r.map.r, r.vw) && r.reset.t >= r.map.t && r.reset.b <= r.map.b && r.resetCut <= 0,
        `${L}: Reset shows whole inside the map (button ${JSON.stringify(r.reset)}, its word overflows by ${r.resetCut} px)`);
      // Share at the map's top right, the zoom and Reset buttons at its bottom right (Bryan, 2026-12-06: "move it to top
      // right and move reset and +- controls to bottom right on desktop"), and no hint line under the title
      // (the Street Safety map's summary card covers its right side, so there Share ends its title's row, right of the h1)
      if (m === safety) check(r.share && r.h1 && r.share.l >= r.h1.r && r.share.b <= r.map.t + r.map.h / 2, `${L}: Share sits right of the title, up top (${JSON.stringify(r.share)})`);
      // a full-screen tool carries the site's header, whose Share copies the same address, so the tool's own goes
      // (fullscreen-site-header, Bryan 2026-12-06: "swap it for the real site's breadcrumbs and real site's layout")
      else if (r.site) check(r.hshare && r.hshare.w > 0 && r.hshare.b <= (r.map ? r.map.t : 1e9) + 1 && !(r.share && r.share.w > 0),
        `${L}: Share sits in the site header, and the tool's own is gone (header ${JSON.stringify(r.hshare)}, tool ${JSON.stringify(r.share)})`);
      else check(r.share && r.map && r.share.l >= r.map.l + r.map.w / 2 && r.share.b <= r.map.t + r.map.h / 2 && r.map.r - r.share.r <= 24,
        `${L}: Share sits in the map's top right corner (${JSON.stringify(r.share)}, map ${JSON.stringify(r.map)})`);
      if (w > 760) for (const [k, b] of [["zoom", r.zoom], ["Reset", r.reset]])
        check(b && r.map && b.l >= r.map.l + r.map.w / 2 && b.t >= r.map.t + r.map.h / 2, `${L}: ${k} sits in the map's bottom right (${JSON.stringify(b)})`);
      check(!r.hint, `${L}: no hint line shows under the title`);
      // Upgrade a Bus Line on a phone keeps its order (Bryan, 2026-11-16): the line picker, then the map
      if (m === optimizer && w <= 760) check(r.pick && r.map && r.pick.b <= r.map.t, `${L}: the line picker comes before the map (${JSON.stringify(r.pick)}, map ${JSON.stringify(r.map)})`);
      // Rush-Hour Traffic: its headline figure has its own lines, above the sources sentence and not beside it
      if (m === sideStreet) check(r.fig && r.src && r.num && r.cap && r.src.t - r.fig.b >= 6 && r.cap.t >= r.num.b - 1,
        `${L}: the figure, its number on a line of its own, sits above the sources (figure ${JSON.stringify(r.fig)}, sources ${JSON.stringify(r.src)})`);
      if (w > 760) check(r.font >= 20, `${L}: the title is 20 px or more (${r.font})`);
      await page.close();
    }
  }
}

// node tests/map-pages-browser-test.mjs [chromium|webkit] [dev-routes]: the second argument runs only the dev server check
const which = process.argv[2] ? [process.argv[2]] : Object.keys(PROFILES);
for (const name of which) {
  const prof = PROFILES[name];
  const browser = await prof.engine.launch();
  console.log("== " + prof.label);
  if (ONLY_GRID) { if (name === "chromium") await gridLayout(browser); await browser.close(); continue; }
  if (ONLY_TITLES) { await mapTitles(browser); await browser.close(); continue; }
  if (ONLY_COMFORT) {
    await panelFills(browser, prof, comfort.path, "?mode=bike");
    await controlBar(browser, prof, comfort.path, COMFORT_BAR_Q, ['.seg button[aria-pressed="true"]', "#tod"], true);
    await comfortLayers(browser, prof);
    await comfortWalkCorners(browser, prof);
    await comfortScale(browser, prof);
    await comfortCornerRatings(browser, prof);
    await comfortCornerPanel(browser, prof);
    await comfortFactorColumns(browser, prof);
    await comfortAdvancedStreets(browser, prof);
    await comfortStoryPanel(browser, prof);
    await comfortStreetView(browser, prof);
    await browser.close(); continue;
  }
  await safetyLayout(browser, prof);
  await safetyChartPick(browser, prof);
  if (ONLY_SAFETY) { await browser.close(); continue; }
  await devServerRoutes(browser, prof);
  if (process.argv[3] === "dev-routes") { await browser.close(); continue; }
  await routeView(browser, prof, RVP);                 // the packed files the public site serves, every trip type
  await routeView(browser, prof, RV, ["grocery", "work"]);   // the board copy's plain files
  if (name === "chromium") await gridLayout(browser);
  if (name === "chromium") await mapTitles(browser);
  if (name === "chromium") await titleClearsControls(browser);
  await panelFills(browser, prof, cm.path, "?kind=grocery");   // one trip type's map: all trip types opens as small multiples
  await modesRepaint(browser, prof, cm.path);
  await panelFills(browser, prof, comfort.path, "?mode=bike");
  await controlBar(browser, prof, cm.path, "?kind=grocery", ["#kind", "#where"]);
  await controlBar(browser, prof, comfort.path, COMFORT_BAR_Q, ['.seg button[aria-pressed="true"]', "#tod"], true);
  await periodHours(browser, prof);
  await comfortLayers(browser, prof);
  if (!prof.touch) for (const p of [safety.path, comfort.path]) await wheelZooms(browser, prof, p);
  await comfortWalkCorners(browser, prof);
  await comfortScale(browser, prof);
  await comfortCornerRatings(browser, prof);
  await comfortCornerPanel(browser, prof);
  await comfortFactorColumns(browser, prof);
  await comfortAdvancedStreets(browser, prof);
  await comfortStoryPanel(browser, prof);
  await comfortStreetView(browser, prof);
  await browser.close();
}
server.close();
fs.rmSync(DEV_ROUTES, { recursive: true, force: true });
// The comfort map's corner panel speed (tests/comfort-corner-speed-test.mjs, its own file and page), run with the
// Chromium job's full pass so CI checks it.
if (process.argv[2] === "chromium" && process.argv.length === 3) {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [nodePath.join(HERE, "comfort-corner-speed-test.mjs")], { stdio: "inherit" });
  check(r.status === 0, "the comfort map's corner panel speed test passes");
}
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
