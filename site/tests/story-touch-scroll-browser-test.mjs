#!/usr/bin/env node
// A one-finger drag over a map story scrolls the page (Bryan, 2026-12-15, on Part 1.3's comfort story on an iPad: "I
// can get stuck in a story on prod. Like in the traffic stress story, I tried to scroll with my finger dragging and it
// went nowhere.").
//
// A story frames its map (?story) with pointer-events: none on the frame, but iPad and iPhone Safari still honour the
// touch-action of what is inside the frame, and the comfort and convenience maps' story frames were fully interactive,
// so MapLibre had set touch-action: none on their canvas and a drag over the map scrolled nothing. Chromium honours the
// frame's pointer-events: none, so to stand in for Safari the parent here frames each story map with pointer events
// on, as Safari in effect treats it, and drags over it with a real touch gesture (an iPad's 820 by 1180, touch on).
// For each story map:
//   - the map's canvas is touch-action: auto and its drag and touch-zoom handlers are off, and
//   - an upward one-finger drag over the map scrolls the page.
// And the same map opened as the tool (no ?story) keeps one-finger drag and pinch, so tool maps stay interactive.
//
// Run: node tests/story-touch-scroll-browser-test.mjs. Needs Playwright's Chromium and the network (the basemap).
import http from "node:http";
import { chromium } from "playwright";

const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const files = new Map();
const add = (p, body) => files.set(p, body);
const MAPS = [];
for (const [mod, query] of [["transportation-comfort-map", "?story&flow"], ["transportation-convenience-map", "?story=1&flow"]]) {
  const m = await import(`../src/pages/${mod}.mjs`);
  add(m.path + "/", await m.render());
  for (const pg of await m.pages()) add(pg.path, pg.html ?? pg.body ?? pg.content);
  MAPS.push({ name: mod, url: m.path + "/" + query, tool: m.path + "/" });
}
// A tall page with the map pinned in it, as a story pins its frame, with room above and below to scroll.
const parent = (src) => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0">
<div style="height:600px;background:#eee"></div>
<div style="position:relative;height:4000px"><div style="position:sticky;top:0;height:100vh">
<iframe id="f" src="${src}" style="display:block;width:100%;height:100%;border:0;pointer-events:auto"></iframe></div></div>
<div style="height:600px;background:#eee"></div>`;
const server = http.createServer((q, r) => {
  const url = new URL(q.url, "http://x");
  if (url.pathname === "/parent") { r.setHeader("content-type", "text/html"); return r.end(parent(url.searchParams.get("src"))); }
  const body = files.get(decodeURIComponent(url.pathname));
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", typeOf(url.pathname));
  r.end(body == null ? "" : body);
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const BASE = "http://127.0.0.1:" + server.address().port;

let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const gestures = () => {
  const c = document.querySelector(".maplibregl-canvas-container"), map = document.querySelector(".maplibregl-map")?.sfGL;
  return c && map ? { touchAction: getComputedStyle(c).touchAction, canvas: getComputedStyle(c.querySelector("canvas")).touchAction,
    dragPan: map.dragPan.isEnabled(), touchZoom: map.touchZoomRotate.isEnabled() } : null;
};

const browser = await chromium.launch();
try {
  for (const m of MAPS) {
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/parent?src=${encodeURIComponent(m.url)}`);
    await page.evaluate(() => window.scrollTo(0, 700));
    const frame = await (await page.waitForSelector("#f")).contentFrame();
    await frame.waitForFunction(() => document.querySelector(".maplibregl-map")?.sfGL, null, { timeout: 90000 });
    const g = await frame.evaluate(gestures);
    check(g && g.touchAction !== "none" && g.canvas !== "none", `${m.name} story: the map's canvas leaves touches to the page (touch-action ${g && g.touchAction}, canvas ${g && g.canvas})`);
    check(g && !g.dragPan && !g.touchZoom, `${m.name} story: one-finger drag and pinch are off (dragPan ${g && g.dragPan}, touchZoomRotate ${g && g.touchZoom})`);
    // Drag once the map has drawn and its page has settled: a drag while the frame is still busy loading can be
    // dropped by the browser before it reaches either page. A few tries, so a busy CI machine doesn't fail it.
    await frame.waitForFunction(() => { const m = document.querySelector(".maplibregl-map").sfGL; return m.sfLoaded && m.loaded(); }, null, { timeout: 60000 })
      .catch(() => console.log(`note ${m.name} story: the map had not finished loading after 60 s; dragging anyway`));
    await page.waitForTimeout(1500);
    const cdp = await ctx.newCDPSession(page);
    let before = 0, after = 0;
    for (let k = 0; k < 3 && after - before <= 100; k++) {
      await page.evaluate(() => window.scrollTo(0, 700));
      await page.waitForTimeout(300);
      before = await page.evaluate(() => window.scrollY);
      await cdp.send("Input.synthesizeScrollGesture", { x: 410, y: 700, yDistance: -400, gestureSourceType: "touch", speed: 400, repeatCount: 1 });
      await page.waitForTimeout(800);
      after = await page.evaluate(() => window.scrollY);
    }
    if (after - before > 100) check(true, `${m.name} story: an upward drag over the map scrolls the page (scrollY ${before} to ${after})`);
    else {
      // The same drag with the map hidden: where that doesn't scroll the page either, this browser doesn't scroll for a
      // synthetic touch drag at all (Linux CI's headless Chromium), so the drag says nothing and the checks above stand.
      const under = await frame.evaluate(() => { const e = document.elementFromPoint(410, 100); return e && e.tagName + "." + e.className + " " + getComputedStyle(e).touchAction; });
      await page.evaluate(() => { document.getElementById("f").style.visibility = "hidden"; window.scrollTo(0, 700); });
      await page.waitForTimeout(300);
      await cdp.send("Input.synthesizeScrollGesture", { x: 410, y: 700, yDistance: -400, gestureSourceType: "touch", speed: 400 });
      await page.waitForTimeout(800);
      const bare = await page.evaluate(() => window.scrollY);
      if (bare - 700 > 100) check(false, `${m.name} story: an upward drag over the map scrolls the page (scrollY ${before} to ${after}; under the finger ${under}; with the map hidden it scrolls to ${bare})`);
      else console.log(`skip ${m.name} story: this browser doesn't scroll for a synthetic touch drag even with the map hidden, so the drag isn't checked here`);
    }

    // the tool itself keeps its gestures
    await page.goto(BASE + m.tool);
    await page.waitForFunction(() => document.querySelector(".maplibregl-map")?.sfGL, null, { timeout: 90000 });
    const t = await page.evaluate(gestures);
    check(t && t.dragPan && t.touchZoom, `${m.name} tool: one-finger drag and pinch still move the map (dragPan ${t && t.dragPan}, touchZoomRotate ${t && t.touchZoom})`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (fail) { console.error(`story-touch-scroll-browser-test: ${fail} failed`); process.exit(1); }
console.log("story-touch-scroll-browser-test: pass");
