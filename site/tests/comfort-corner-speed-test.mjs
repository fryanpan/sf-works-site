#!/usr/bin/env node
// The comfort map's corner panel shows within a second of the click, on a slow link. Bryan, 2026-12-07, on the
// comfort map with biking and a district picked: "Loading times after opening an intersection were very long (like
// 5s)". The panel waited for the corner's data tile (tools/travel/comfort-map.html, tile()), which was only asked for
// once the click's double-click wait had run out, so every first click in a part of the map paid the wait plus the
// network. The page now fetches the tiles at the middle of the view once the map settles at street zoom, a hovered
// spot's tile, and a tapped spot's tile at the tap.
//
// Here every data tile takes TILE_DELAY_MS to arrive, standing in for a slow phone or board connection. At 1366 px,
// biking, District 5, streets and intersections both shown, zoomed to street level, the test clicks the scored corner
// nearest the middle of the map and times from the click to the first frame whose panel shows the corner's score and
// its row for each street crossed. That has to be under BUDGET_MS, the tool UX guidelines' one second for an answer to show.
// It repeats for a second corner, after going back to the map.
//
//   node site/tests/comfort-corner-speed-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium). CI runs it from the end of
// tests/map-pages-browser-test.mjs chromium.
import http from "node:http";
import { chromium } from "playwright";

const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const BUDGET_MS = 1000, TILE_DELAY_MS = 2000;

const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
files.set(comfort.path + "/", { body: Buffer.from(await comfort.render()), type: "text/html; charset=utf-8" });
for (const pg of await comfort.pages()) files.set(pg.path, { body: Buffer.from(pg.html ?? pg.body ?? pg.content), type: typeOf(pg.path) });
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port;

let failures = 0, passes = 0;
function check(ok, what) { if (ok) { passes++; console.log("  ok   " + what); } else { failures++; console.log("  FAIL " + what); } }

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errors = []; page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/comfort-map/tiles/*.json", async (route) => { await new Promise((ok) => setTimeout(ok, TILE_DELAY_MS)); await route.continue(); });
await page.goto(BASE + comfort.path + "/?mode=bike&d=5&lay=both", { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__ready === 2, null, { timeout: 120000 });
// zoom to street level, where people click corners, and let the map settle as a reader looking at it would
await page.evaluate(async () => { const m = document.getElementById("map").sfGL; m.jumpTo({ zoom: 15.5 }); await new Promise((ok) => m.once("idle", ok)); });
await page.waitForTimeout(TILE_DELAY_MS + 1500);

for (const round of [1, 2]) {
  const pt = await page.evaluate(() => {
    const map = document.getElementById("map").sfGL, c = map.getCanvas().getBoundingClientRect(), mid = [c.width / 2, c.height / 2];
    const fs = map.queryRenderedFeatures({ layers: ["corners"] }).filter((f) => f.properties.b >= 0);
    if (!fs.length) return null;
    const at = (f) => map.project(f.geometry.coordinates), d = (f) => { const p = at(f); return Math.hypot(p.x - mid[0], p.y - mid[1]); };
    const f = fs.sort((a, z) => d(a) - d(z))[0], p = at(f);
    return { x: c.left + p.x, y: c.top + p.y };
  });
  check(pt, `round ${round}: a scored corner near the middle of the map to click`);
  if (!pt) break;
  await page.evaluate(() => {
    window.__seen = null; window.__down = null;
    addEventListener("pointerdown", (e) => { if (window.__down == null) window.__down = e.timeStamp; }, { capture: true, once: true });
    const P = document.getElementById("panel");
    (function w() { const t = P.innerText; if (window.__down != null && /people comfortable/i.test(t) && /\d+%|no score/i.test(t) && P.querySelector("details.xing")) window.__seen = performance.now(); else requestAnimationFrame(w); })();
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForFunction(() => window.__seen != null, null, { timeout: 15000 }).catch(() => {});
  const ms = await page.evaluate(() => (window.__seen == null || window.__down == null ? null : Math.round(window.__seen - window.__down)));
  check(ms != null && ms <= BUDGET_MS, `round ${round}: the corner panel shows its score and reasons ${ms == null ? "never (15 s)" : ms + " ms"} after the click (budget ${BUDGET_MS} ms, tiles ${TILE_DELAY_MS} ms away)`);
  await page.evaluate(() => { const b = document.getElementById("back"); if (b) b.click(); });
  await page.waitForTimeout(1500);
  // the second corner: somewhere else, once the map settles there
  if (round === 1) {
    await page.evaluate(async () => { const m = document.getElementById("map").sfGL, c = m.getCenter(); m.jumpTo({ center: [c.lng + 0.012, c.lat - 0.006], zoom: 15.5 }); await new Promise((ok) => m.once("idle", ok)); });
    await page.waitForTimeout(TILE_DELAY_MS + 1500);
  }
}
check(!errors.length, `no script errors (${errors.slice(0, 2).join("; ")})`);
await browser.close();
server.close();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
