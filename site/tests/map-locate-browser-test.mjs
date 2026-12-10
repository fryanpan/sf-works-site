// The "my location" button every site map carries (sfMap's locate() in src/maplibre.mjs), in a real browser. Asked
// for on 2026-12-08, on the comfort map: "can you let me show and zoom in on my current location by tapping a button
// like in bike map?"
//
//   - The comfort map and the Street Safety Map each show the button, at a laptop's width and a phone's (390 px),
//     inside the map and clear of the map's title.
//   - With the browser's location mocked to City Hall and allowed, a tap moves the map to it, zoomed to a few blocks.
//   - In a frame that doesn't delegate geolocation (the board's app view allows only the microphone), a tap shows one
//     short line saying the location isn't available in a frame, and nothing goes to the console as an error.
//   - Only the full map has it (Bryan, 2026-12-08: "Current location should not be shown on these maps. Only make that
//     available in the full map and default to off until the user decides they want to see location."): a map story's
//     frame (?story), a board doc's embed (cw-embed=1) and an embedded Street Safety view show no button and no dot and
//     never ask for a location, even with location allowed; the full map asks for none until the button is tapped.
//
// The pages are rendered by the site's own page modules. Run: node tests/map-locate-browser-test.mjs. Needs
// Playwright's Chromium: npx playwright install chromium.

import http from "node:http";
import { chromium } from "playwright";

const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const safety = await import("../src/pages/transportation-street-safety.mjs");

const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const add = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
add(comfort.path + "/", await comfort.render(), "text/html; charset=utf-8");
for (const pg of await comfort.pages()) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
add(safety.path + "/", safety.render(), "text/html; charset=utf-8");
for (const pg of safety.pages()) if (!pg.path.startsWith(safety.path + "/view/")) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const PORT = server.address().port, BASE = "http://127.0.0.1:" + PORT;
// a second origin for the frame's host page, as the board's page is to the app it frames
const HOST = "http://localhost:" + PORT;
add("/frame-host/", `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style>
<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals allow-same-origin" allow="microphone" src="${BASE}${comfort.path}/?cw-frame=1"></iframe>`);

let failures = 0, passes = 0;
function check(ok, what) { if (ok) passes++; else { failures++; console.log("  FAIL " + what); } console.log((ok ? "  ok   " : "       ") + what); }
const CITY_HALL = { latitude: 37.77929, longitude: -122.41924 };
const loaded = (frame) => frame.waitForFunction(() => { const m = document.querySelector(".maplibregl-map"); return m && m.sfGL && m.sfGL.sfLoaded; }, null, { timeout: 90000 });
const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const browser = await chromium.launch();
try {
  const sizes = [["1366", { viewport: { width: 1366, height: 768 } }], ["390", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]];
  for (const [label, ctxOpts] of sizes) {
    const ctx = await browser.newContext({ ...ctxOpts, geolocation: CITY_HALL, permissions: ["geolocation"] });
    for (const [name, path] of [["comfort map", comfort.path], ["Street Safety Map", safety.path]]) {
      const page = await ctx.newPage();
      const errors = []; page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(BASE + path + "/");
      await loaded(page);
      const btn = page.locator(".maplibregl-ctrl-geolocate").first();
      await btn.waitFor({ state: "visible", timeout: 10000 });
      check(await btn.isEnabled(), `${name} at ${label}: the my location button shows and is enabled`);
      const b = await btn.boundingBox(), m = await page.locator(".maplibregl-map").first().boundingBox();
      check(b && m && b.x >= m.x && b.y >= m.y && b.x + b.width <= m.x + m.width + 0.5 && b.y + b.height <= m.y + m.height + 0.5,
        `${name} at ${label}: the button sits inside the map`);
      const title = await page.locator(".map-title h1").first().boundingBox().catch(() => null);
      check(!overlap(b, title), `${name} at ${label}: the button doesn't cover the map's title`);
      if (label === "390") {
        // nothing over it: the button itself is what a tap at its centre lands on
        const hit = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(".maplibregl-ctrl-geolocate")); }, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
        check(hit, `${name} at 390: nothing covers the button`);
      }
      if (ctxOpts.hasTouch) await btn.tap(); else await btn.click();
      const moved = await page.waitForFunction(({ lat, lng }) => {
        const map = document.querySelector(".maplibregl-map").sfGL, c = map.getCenter();
        return !map.isMoving() && Math.abs(c.lat - lat) < 0.002 && Math.abs(c.lng - lng) < 0.002 && map.getZoom() >= 14 ? map.getZoom() : false;
      }, { lat: CITY_HALL.latitude, lng: CITY_HALL.longitude }, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => false);
      check(moved !== false && moved <= 16.01, `${name} at ${label}: a tap moves the map to the mocked location, zoomed in to 16 at most (zoom ${moved})`);
      check(await page.locator(".maplibregl-user-location-dot").count() === 1, `${name} at ${label}: the reader's dot is drawn`);
      check(errors.length === 0, `${name} at ${label}: no page errors (${errors.join("; ")})`);
      await page.close();
    }
    await ctx.close();
  }

  // The Street Safety Map's folded Summary Chart, on a phone, stays clear of every map button (location, +, -, Reset
  // view): it covered Reset view at 390 px (Bryan, 2026-12-08), which fails the rule that nothing covers the content.
  for (const w of [390, 360]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(BASE + safety.path + "/");
    await loaded(page);
    await page.locator(".maplibregl-ctrl-geolocate").first().waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const box = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
      const chart = document.querySelector(".sm-chart");
      return {
        folded: !!(chart && chart.classList.contains("folded")), chart: chart && box(chart),
        buttons: [...document.querySelectorAll(".maplibregl-ctrl-top-right button, .maplibregl-ctrl-top-left button, .maplibregl-ctrl-bottom-right button")]
          .filter((b) => b.offsetWidth).map((b) => ({ name: b.getAttribute("aria-label") || b.title || b.className, ...box(b) })),
      };
    });
    check(r.folded && r.chart, `Street Safety Map at ${w}: the Summary Chart opens folded`);
    const reset = r.buttons.find((b) => /reset|all of san francisco/i.test(b.name));
    check(!!reset, `Street Safety Map at ${w}: the Reset view button is there`);
    check(reset && !overlap(reset, r.chart), `Street Safety Map at ${w}: the folded Summary Chart doesn't cover the Reset view button`);
    const hits = r.buttons.filter((b) => overlap(b, r.chart)).map((b) => b.name);
    check(r.buttons.length >= 4 && hits.length === 0, `Street Safety Map at ${w}: no map button under the folded chart (${r.buttons.length} buttons; under it: ${hits.join(", ")})`);
    await ctx.close();
  }

  // Embedded and story maps: no location button, no dot, no location asked for. The full map: no ask before the tap.
  // Every call to the browser's location API is counted from before the page's own scripts run.
  const COUNT = () => {
    window.__geoCalls = 0;
    const g = navigator.geolocation; if (!g) return;
    for (const k of ["getCurrentPosition", "watchPosition"]) { const f = g[k].bind(g); g[k] = (...a) => { window.__geoCalls++; return f(...a); }; }
  };
  const view = (await safety.pages()).find((pg) => pg.path.startsWith(safety.path + "/view/"));
  add(view.path.replace(/\/?$/, "/"), view.html ?? view.body ?? view.content, "text/html; charset=utf-8");
  const embeds = [
    ["comfort map story frame", comfort.path + "/?story"],
    ["comfort map story frame on the board", comfort.path + "/?story&cw-frame=1&cw-embed=1"],
    ["comfort map in a board doc", comfort.path + "/?cw-embed=1"],
    ["Street Safety view in a board doc", view.path.replace(/\/?$/, "/") + "?cw-embed=1"],
  ];
  for (const [label, ctxOpts] of sizes) {
    const ctx = await browser.newContext({ ...ctxOpts, geolocation: CITY_HALL, permissions: ["geolocation"] });
    await ctx.addInitScript(COUNT);
    for (const [name, url] of embeds) {
      const page = await ctx.newPage();
      await page.goto(BASE + url);
      await loaded(page);
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => ({ btn: document.querySelectorAll(".maplibregl-ctrl-geolocate").length,
        dot: document.querySelectorAll(".maplibregl-user-location-dot, .maplibregl-user-location-accuracy-circle").length, calls: window.__geoCalls }));
      check(r.btn === 0, `${name} at ${label}: no my location button (${r.btn})`);
      check(r.dot === 0, `${name} at ${label}: no location dot (${r.dot})`);
      check(r.calls === 0, `${name} at ${label}: never asks for the location (${r.calls} calls)`);
      await page.close();
    }
    const page = await ctx.newPage();
    await page.goto(BASE + comfort.path + "/");
    await loaded(page);
    const btn = page.locator(".maplibregl-ctrl-geolocate").first();
    await btn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(1500);
    const pre = await page.evaluate(() => ({ dot: document.querySelectorAll(".maplibregl-user-location-dot").length, calls: window.__geoCalls }));
    check(pre.dot === 0 && pre.calls === 0, `full comfort map at ${label}: no dot and no location asked for before the tap (${pre.calls} calls)`);
    if (ctxOpts.hasTouch) await btn.tap(); else await btn.click();
    const asked = await page.waitForFunction(() => window.__geoCalls > 0, null, { timeout: 10000 }).then(() => true).catch(() => false);
    check(asked, `full comfort map at ${label}: the tap asks for the location`);
    await ctx.close();
  }

  // the board's app view of the full map: another origin, sandboxed, allowing only the microphone
  const ctx =await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: CITY_HALL, permissions: ["geolocation"] });
  const page = await ctx.newPage();
  const consoleErrors = []; page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  await page.goto(HOST + "/frame-host/");
  const frame = page.frames().find((f) => f.url().includes(comfort.path)) || (await page.waitForEvent("frameattached"));
  await loaded(frame);
  const btn = frame.locator(".maplibregl-ctrl-geolocate").first();
  await btn.waitFor({ state: "visible", timeout: 10000 });
  await frame.waitForTimeout(500);
  const before = await frame.evaluate(() => document.querySelector(".maplibregl-map").sfGL.getCenter().toArray());
  await btn.tap();
  const msg = frame.locator(".sf-locate-msg");
  await msg.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  check(await msg.isVisible().catch(() => false), "in a frame without geolocation: a tap shows the short message");
  check(/frame/.test(await msg.textContent().catch(() => "")), "in a frame without geolocation: the message says it's the frame");
  const after = await frame.evaluate(() => document.querySelector(".maplibregl-map").sfGL.getCenter().toArray());
  check(before[0] === after[0] && before[1] === after[1], "in a frame without geolocation: the map stays where it was");
  const geoErrors = consoleErrors.filter((t) => /geolocat|location/i.test(t));
  check(geoErrors.length === 0, `in a frame without geolocation: no console errors about it (${geoErrors.join("; ")})`);
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
