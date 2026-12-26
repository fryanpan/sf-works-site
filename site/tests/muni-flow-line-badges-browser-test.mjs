#!/usr/bin/env node
// Bryan, 2026-12-09 on the crowding story's "Its Key Lines" step: "How come there's no 14R label on
// routes?" The flow's line badges (src/muni-riders.mjs) were placed along each line, and MapLibre drops a line-placed
// badge wherever no single stretch is long enough on screen to hold it; the 14R is drawn as short stop-to-stop
// stretches, so at the story's opening zoom it had no badge. Each top line now gets one badge, a point mid-run.
//
// In the story frame on the lines step's state (part-1/transit.mdx: Bayview tract 234, lines by crowding), at 1366, 700
// and 390 wide:
//   the busiest line's badge is on the map at every width
//   at 700 and wider, every one of the area's top four lines has its badge on the map
//   at every width, the badges are above the basemap's street names, which otherwise take a badge's place where they meet
//
//   node tests/muni-flow-line-badges-browser-test.mjs [--shots <dir>]
//
// Needs Playwright's Chromium and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ct = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const files = new Map([[ct.path + "/", ct.render()]]);
for (const f of typeof ct.pages === "function" ? ct.pages() : []) files.set(f.path, f.html);
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, body = files.get(u);
  if (body == null) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": u.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 900], [700, 700], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + ct.path + "/?story=1");
    await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
    await page.evaluate(() => window.ccSetState({ layer: "lines", metric: "crowd", tract: "06075023400" }));
    await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.flow > 0, null, { timeout: 30000 });
    // the badges, once the map has settled: the top lines as the flow file lists them, and the ones MapLibre placed
    let r = null;
    for (let t = 0; t < 30; t++) {
      await page.waitForTimeout(600);
      r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, top = window.__riderFlows["tract-06075023400"].commute.lines.slice(0, 4).map((l) => l[0]);
        if (!map.loaded() || map.isMoving()) return null;
        let placed;
        // MapLibre's query can throw after two quick data sends (the feature index loses its raw data, as
        // src/muni-crowded-trips.mjs notes where it counts marks); one more send of the same data mends it
        try { placed = [...new Set(map.queryRenderedFeatures({ layers: ["rf-label"] }).map((f) => f.properties.l))]; } catch (e) {
          placed = ["error: " + e.message];
          for (const id of ["rf-lb", "rf-br"]) map.getSource(id).setData(map.getSource(id).serialize().data);
        }
        return { top, placed };
      });
      // a query made while the flow's data is being swapped can throw; that is not an answer yet
      if (r && r.placed.length && !String(r.placed[0]).startsWith("error:")) break;
    }
    check(r && r.top.length && r.placed.includes(r.top[0]), `${w}: the tract's busiest line, the ${r && r.top[0]}, has its badge on the map (placed: ${r && r.placed.join(", ")})`);
    if (w >= 700) check(r && r.top.every((l) => r.placed.includes(l)), `${w}: all four top lines have their badge (${r && r.top.join(", ")}; placed: ${r && r.placed.join(", ")})`);
    const over = await page.evaluate(() => { const ids = document.querySelector(".cct-map").sfGL.getStyle().layers.map((l) => l.id), at = ids.indexOf("rf-label"); return { names: ids.filter((x) => /^highway-name-/.test(x)).length, over: ids.filter((x, i) => i > at && /^(highway-name-|poi-quiet$)/.test(x)) }; });
    check(over.names && !over.over.length, `${w}: the badges are above all ${over.names} layers of street names (${over.over.join(", ") || "none over them"})`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `story-badges-${w}.png`) });
    check(!errors.length, `${w}: no script errors ${errors.join("; ")}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
