// The convenience map's grid of small maps takes its tiles' size from the room it has (Bryan, 2026-12-07: "On bigger
// screens, please increase map size to take up more of the screen -- the goal is to have roughly 15 maps fit into the
// browser window in the current aspect ratio (slightly taller than wide)").
//
// On the full map, in a real browser: at 1366 by 768 and 1920 by 1080, 13 to 17 tiles sit wholly inside the grid's
// visible area, each tile taller than wide; at 390 by 844 the phone's two columns are unchanged.
//
// Run: node tests/convenience-grid-size-browser-test.mjs. Needs Playwright's Chromium and the network (MapLibre).

import http from "node:http";
import { chromium } from "playwright";

const conv = await import("../src/pages/transportation-convenience-map.mjs");
const type = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const files = new Map([[conv.path + "/", { body: Buffer.from(await conv.render()), type: "text/html; charset=utf-8" }]]);
for (const pg of await conv.pages()) files.set(pg.path, { body: Buffer.isBuffer(pg.html) ? pg.html : Buffer.from(pg.html), type: type(pg.path) });
const server = http.createServer((req, res) => {
  const f = files.get(new URL(req.url, "http://x").pathname);
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.type });
  res.end(f.body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}${conv.path}/`;

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [1920, 1080], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(url, { waitUntil: "load" });
    const ready = await page.waitForFunction(() => window.__ready && document.querySelectorAll("#multi .sm[data-k] canvas").length, null, { timeout: 90000 }).then(() => true, () => false);
    check(ready, `${w}: the grid of small maps draws`);
    if (!ready) { await page.close(); continue; }
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => {
      const box = document.getElementById("multi"), r = box.getBoundingClientRect();
      const top = Math.max(r.top, 0), bottom = Math.min(r.top + box.clientHeight, innerHeight);
      const tiles = [...box.querySelectorAll(".sm[data-k]")].map((t) => t.getBoundingClientRect());
      return {
        total: tiles.length,
        full: tiles.filter((t) => t.top >= top - 1 && t.bottom <= bottom + 1 && t.left >= r.left - 1 && t.right <= r.right + 1).length,
        cols: new Set(tiles.map((t) => Math.round(t.left))).size,
        tw: Math.round(tiles[0].width), th: Math.round(tiles[0].height),
      };
    });
    if (w >= 1366) {
      check(g.full >= 13 && g.full <= 17, `${w}x${h}: about 15 tiles fit in the grid's visible area (${g.full} of ${g.total}, ${g.cols} across, ${g.tw} by ${g.th} px)`);
      check(g.th > g.tw, `${w}x${h}: each tile is taller than wide (${g.tw} by ${g.th})`);
    } else {
      check(g.cols === 2, `${w}: the phone keeps two columns (${g.cols})`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
