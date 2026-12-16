// The Rush-Hour Traffic map stays a standalone tool: /transportation/side-street-traffic/ opens on its full view, the
// same at 1366 by 768 and at 390 by 844. Bryan, 2026-12-13: "The traffic map is meant to be a standalone flexible tool
// for exploration -- please make sure it remains that way. And this article has the story." Part 1.7's story runs
// in its article, through its own frame (src/pages/embed-side-street-traffic-story.mjs); none of it reaches the tool.
//
// On opening, in a real browser:
//   - every Street type box is ticked;
//   - the range key shows every class (none greyed) and its slider sits at the bottom;
//   - no story: no step cards, no story pointer, no story labels, no story frame;
//   - the map has drawn.
//
// Run: node tests/side-street-traffic-tool-opening-browser-test.mjs. Needs Playwright's Chromium and the network
// (MapLibre, the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

const tool = await import("../src/pages/transportation-side-street-traffic.mjs");
const html = tool.render();
const DATA = path.join(SITE, "data/side-street-traffic");
const server = http.createServer((q, r) => {
  const u = q.url.split("?")[0];
  if (u === tool.path || u === `${tool.path}/`) { r.setHeader("content-type", "text/html"); r.end(html); return; }
  const f = u.startsWith(`${tool.path}/`) ? path.join(DATA, path.basename(u)) : null;
  if (f && fs.existsSync(f)) { r.setHeader("content-type", f.endsWith(".json") ? "application/json" : "text/plain"); r.end(fs.readFileSync(f)); return; }
  r.statusCode = 404; r.end();
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}${tool.path}/`;

const browser = await chromium.launch();
try {
  for (const [w, h, tag] of [[1366, 768, "laptop"], [390, 844, "phone"]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: tag === "phone", hasTouch: tag === "phone" });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector(".maplibregl-canvas") && document.querySelectorAll("#ftype input").length > 0, null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    const s = await page.evaluate(() => {
      const boxes = (sel) => [...document.querySelectorAll(sel)].map((e) => e.checked);
      const slider = document.querySelector("#kv .sk-r");
      return {
        types: boxes("#ftype input"),
        greyed: document.querySelectorAll("#kv .sk-c.off").length, classes: document.querySelectorAll("#kv .sk-c").length,
        level: slider ? Number(slider.value || slider.getAttribute("value") || 0) : 0,
        steps: document.querySelectorAll(".sm-step, .sm-story").length, pointer: document.querySelectorAll(".sf-ptr.on").length,
        labels: document.querySelectorAll(".sf-callout").length, frames: document.querySelectorAll("iframe").length,
        canvas: (() => { const c = document.querySelector(".maplibregl-canvas"); return c ? c.width * c.height : 0; })(),
      };
    });
    check(s.types.length === 4 && s.types.every(Boolean), `${tag}: every Street type box is ticked (${JSON.stringify(s.types)})`);
    check(s.classes === 6 && s.greyed === 0 && s.level === 0, `${tag}: the key shows every class, none faded (${s.classes} classes, ${s.greyed} greyed, slider at ${s.level})`);
    check(s.steps === 0 && s.pointer === 0 && s.labels === 0 && s.frames === 0, `${tag}: no story on the tool (${s.steps} story blocks, ${s.pointer} pointers, ${s.labels} labels, ${s.frames} frames)`);
    check(s.canvas > 0, `${tag}: the map has drawn`);
    check(!errors.length, `${tag}: no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.log(`side-street-traffic-tool-opening-browser-test: ${failures.length} failed`); process.exit(1); }
console.log("side-street-traffic-tool-opening-browser-test: all passed");
