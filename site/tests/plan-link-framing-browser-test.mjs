#!/usr/bin/env node
// A link that outlines a street plan (plan=, src/plan-places.js) opens with the whole plan in plain sight: on screen and
// under none of the page's boxes, on both maps, at phone sizes, a phone on its side and a laptop. The page is the one the
// site publishes, with its breadcrumb menu and Feedback button, which wrap the injury map's title and push its boxes down.
// At 360x640 the plan once opened behind the Filters box, and on a phone on its side behind the filters and the key.
//
//   node tests/plan-link-framing-browser-test.mjs      SHOTS=<folder> also writes a screenshot of each
//
// Needs Playwright's Chromium. The basemap is the site's fallback: Google's needs the live site's key.
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const token = process.env.USERBACK_TOKEN; process.env.USERBACK_TOKEN = "test";
const { renderFile } = await import("../scripts/site-files.mjs");
const SHOTS = process.env.SHOTS || "", files = new Map(), T = "/transportation";
for (const m of ["street-safety", "comfort-map"]) {
  files.set(`${T}/${m}/`, [(await renderFile(`transportation/${m}/index.html`)).body, "text/html; charset=utf-8"]);
  for (const p of await (await import(`../src/pages/transportation-${m}.mjs`)).pages()) if (!p.path.endsWith("/") && /\.(js|json)$/.test(p.path)) files.set(p.path, [p.html, p.path.endsWith(".json") ? "application/json" : "text/javascript"]);
}
if (token == null) delete process.env.USERBACK_TOKEN; else process.env.USERBACK_TOKEN = token;
const server = http.createServer((q, r) => { const f = files.get(decodeURIComponent(new URL(q.url, "http://x").pathname)); if (!f) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": f[1], "cache-control": "no-store" }); r.end(f[0]); });
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
let bad = 0; const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };

const PLANS = { bayview: ["c20203.20204.20205.20208.20209.20210.20215.20220.20232.20483.20484.20486.20490.20492.20497.20501.20502.20503.20506.20507.20661.b7260.7261.7496.7893.8922.8954.8955.8956.8957.9551", "-122.38773,37.73505,13.55", "-122.39235,37.72622,-122.38312,37.74388"],
  cesar: ["c20708.20730.20824.23534.23535.23611.b2467.2468.2469.2470.2471.2472.2473", "-122.39432,37.74986,14.22", "-122.40206,37.74940,-122.38657,37.75033"],
  "17th": ["b786.791.792.793.794.795.796.797.798.799.800.801.802.803.804.806.807.808.809.810", "-122.42131,37.76352,13.38", "-122.43519,37.76255,-122.40742,37.76449"] };
const SIZES = [[390, 844], [360, 640], [800, 390], [1366, 768]];
// Points along the outline and around its rings, and what, if anything, hides each: off the screen or the map, or under a box or the title's words.
const look = (page) => page.evaluate(() => {
  const map = [...document.querySelectorAll("*")].find((e) => e.sfGL)?.sfGL, src = map && map.getSource("plan-places"); if (!src) return null;
  const cont = map.getContainer(), m = cont.getBoundingClientRect(), pts = [];
  for (const f of src.serialize().data.features) {
    const l = (f.geometry.type === "Point" ? [f.geometry.coordinates] : f.geometry.coordinates).map((c) => { const p = map.project(c); return [p.x + m.left, p.y + m.top]; });
    l.forEach((b, i) => { const a = l[i - 1] || b, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 15)); for (let k = 1; k <= n; k++) for (const [dx, dy] of [[0, 0], [10, 0], [-10, 0], [0, 10], [0, -10]]) pts.push([a[0] + (b[0] - a[0]) * k / n + dx, a[1] + (b[1] - a[1]) * k / n + dy]); });
  }
  const words = []; for (const e of document.querySelectorAll(".map-title h1, .map-title p")) { const r = document.createRange(); r.selectNodeContents(e); words.push(...[...r.getClientRects()].filter((q) => q.width > 1)); }
  const hidden = {}, no = (w) => { hidden[w] = (hidden[w] || 0) + 1; };
  for (const [x, y] of pts) {
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight || x < m.left || x > m.right || y < m.top || y > m.bottom) { no("off screen"); continue; }
    if (words.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom)) { no("title"); continue; }
    const e = document.elementFromPoint(x, y); if (!e || !(e === cont || map.getCanvasContainer().contains(e)) || e.closest(".sf-plan-label")) no(e ? e.className || e.tagName : "nothing");
  }
  const l = document.querySelector(".sf-plan-label"), r = l && l.getBoundingClientRect(), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const painted = map.queryRenderedFeatures({ layers: ["plan-places-blocks", "plan-places-corners"] }).length;
  return { painted, points: pts.length, hidden, w: Math.round(Math.max(...xs) - Math.min(...xs)), h: Math.round(Math.max(...ys) - Math.min(...ys)), label: !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, header: [!!document.querySelector("[data-feedback-open]"), !!document.querySelector(".crumbs sl-dropdown")] };
});
// The map has nothing left to load or draw, for a whole second.
const drawn = async (page) => { await page.waitForTimeout(1000); await page.waitForFunction(() => { const m = [...document.querySelectorAll("*")].find((e) => e.sfGL)?.sfGL, ok = m && m.loaded() && !m.isMoving(); window.__still = ok ? window.__still || Date.now() : 0; return ok && Date.now() - window.__still > 1000; }, null, { timeout: 60000, polling: 100 }).catch(() => {}); };
const say = (s) => (s ? `${s.w} by ${s.h} px, hidden: ${JSON.stringify(s.hidden)}${s.painted ? "" : ", not painted"}` : "no outline"), clear = (s) => !!s && s.painted > 0 && s.points > 0 && !Object.keys(s.hidden).length && Math.max(s.w, s.h) >= 90;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const [w, h] of SIZES) for (const [plan, [code, at, box]] of Object.entries(PLANS)) for (const [name, url] of [["injuries", `${T}/street-safety/#at=${at}&years=2018-2025&severity=pain&plan=${code}&fit=1`], ["comfort", `${T}/comfort-map/?bounds=${box}&plan=${code}`]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 1000, hasTouch: w < 1000 }), errors = []; page.on("pageerror", (e) => errors.push(e.message)); await page.route(/userback\.io/, (r) => r.abort());
    await page.goto(base + url); await page.waitForFunction(() => document.querySelector(".sf-plan-label"), null, { timeout: 90000 }).catch(() => {}); await drawn(page);
    const s = await look(page), t = `${plan} ${name} ${w}x${h}`; if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${plan}-${name}-${w}x${h}.png`) });
    check(clear(s) && s.label, `${t}: the whole plan is in plain sight, and its label on screen (${say(s)})`);
    check(s && s.header.every(Boolean), `${t}: the page has the live site's menu and Feedback button`); check(!errors.length, `${t}: no page errors ${errors.slice(0, 2).join("; ")}`);
    if (plan === "cesar" && w === 390 && h === 844) {   // the phone turns on its side before the reader touches it, and back
      await page.setViewportSize({ width: 844, height: 390 }); await drawn(page); let r = await look(page); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${plan}-${name}-turned.png`) }); check(clear(r), `${t}: still in plain sight on its side (${say(r)})`);
      await page.setViewportSize({ width: w, height: h }); await drawn(page); r = await look(page); check(clear(r), `${t}: and turned back (${say(r)})`);
      // once the reader has moved the map, nothing frames it again
      const cam = () => page.evaluate(() => { const m = [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL; return [m.getCenter().lng.toFixed(5), m.getZoom().toFixed(3)].join(); });
      await page.locator(".maplibregl-ctrl-zoom-in").first().click(); await page.waitForTimeout(1200); const c = await cam(); await page.setViewportSize({ width: w, height: h - 60 }); await page.waitForTimeout(1500); check((await cam()) === c, `${t}: the reader's own view is kept`);
    }
    await page.close();
  }
} finally { await browser.close(); server.close(); }
console.log(bad ? `plan-link-framing-browser-test: ${bad} failed` : "plan-link-framing-browser-test: ok"); process.exit(bad ? 1 : 0);
