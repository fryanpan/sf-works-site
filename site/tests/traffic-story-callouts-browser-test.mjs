// Part 1.7's story map labels in a real browser: the story frame (src/pages/embed-side-street-traffic-story.mjs, which
// the article's <MapStory map="traffic"> frames) laying out src/map-callouts.mjs's labels for the article's step 6
// (three speed hump labels) and steps 9 and 10 ("Mission", "District 3"), at 1366 by 768 and 390 by 844.
// The screenshots of 2026-12-13 had the area labels drawn off the top of the map, only a sliver and the leader showing,
// and on a phone the leader of "Not yet reviewed" struck through "Accepted, not built". So for each of those steps,
// every label's box:
//   - is whole on screen, and clear of the room the story's words take (the `pad` the flow story sends);
//   - covers no other label, and its leader runs across no other label's words;
//   - covers neither the key nor the flow story's Skip to End button.
//
// The frame is opened on its own and sent each step as the flow story sends it (content/transportation/
// safer-streets-whitepaper/components/flow-story.mjs pad(): the panel column on the left of a wide screen, the tallest
// panel at the foot of a phone, 64 or 72 px at the top for the Skip to End button).
//
// Run: node tests/traffic-story-callouts-browser-test.mjs. Needs Playwright's Chromium and the network (MapLibre, the
// basemap). CALLOUTS_OVERRIDE=<file.js> loads another window.sfCallouts first, to run the checks on an older layout.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";
import { DATA_URL } from "../src/traffic-map/story.mjs";
import * as frame from "../src/pages/embed-side-street-traffic-story.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

const article = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/through-traffic.mdx"), "utf8");
const block = /^<MapStory map="traffic">\n([\s\S]*?)^<\/MapStory>/m.exec(article);
if (!block) throw new Error("through-traffic.mdx has no <MapStory map=\"traffic\">");
const steps = parseSteps(block[1], "through-traffic.mdx");
const html = frame.render(), data = fs.readFileSync(path.join(SITE, "data/side-street-traffic/data.json"));
const server = http.createServer((q, r) => {
  if (q.url.split("?")[0] === DATA_URL) { r.setHeader("content-type", "application/json"); r.end(data); return; }
  r.setHeader("content-type", "text/html"); r.end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}${frame.path}/?story=1&flow`;

// steps (1-based) and the labels each must show
const STEPS = { 6: ["Built", "Accepted, not built", "Not yet reviewed"], 9: ["Mission"], 10: ["District 3"] };
const browser = await chromium.launch();
try {
  for (const [w, h, tag] of [[1366, 768, "laptop"], [390, 844, "phone"]]) {
    // the room the words take, as the flow story sends it: a 340 px panel column from 40 px in, or a phone's panel
    const pad = tag === "phone" ? { top: 64, right: 12, bottom: 300, left: 12 } : { top: 72, right: 24, bottom: 30, left: 410 };
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: tag === "phone", hasTouch: tag === "phone" });
    if (process.env.CALLOUTS_OVERRIDE) await page.addInitScript({ path: process.env.CALLOUTS_OVERRIDE });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__ready === 2, null, { timeout: 60000 });
    for (const [n, want] of Object.entries(STEPS)) {
      await page.evaluate(([state, pad]) => window.postMessage({ type: "sfworks:tm-state", state, pad, duration: 0 }, "*"), [steps[n - 1].state, pad]);
      await page.waitForFunction((k) => document.querySelectorAll(".sf-callout").length === k, want.length, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2000);   // the camera, then the layout it ends with
      const r = await page.evaluate(() => {
        const box = (e) => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
        return {
          labels: [...document.querySelectorAll(".sf-callout")].map((e) => ({ text: e.getAttribute("data-text"), box: box(e.querySelector("span")), all: box(e) })),
          key: box(document.querySelector(".tm-key")), W: innerWidth, H: innerHeight,
        };
      });
      const cross = (p, q) => p && q && p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
      // the flow story's Skip to End button: 44 px tall at the frame's top right, 12 px down (8 on a phone)
      const skip = tag === "phone" ? { left: r.W - 140, top: 8, right: r.W, bottom: 52 } : { left: r.W - 160, top: 12, right: r.W, bottom: 56 };
      const where = `step ${n}, ${tag}`;
      check(JSON.stringify(r.labels.map((l) => l.text).sort()) === JSON.stringify([...want].sort()), `${where}: labels ${r.labels.map((l) => l.text).join(", ") || "none"}`);
      for (const l of r.labels) {
        const b = l.box;
        check(b.left >= 0 && b.top >= 0 && b.right <= r.W && b.bottom <= r.H, `${where}: "${l.text}" is whole on screen (${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)})`);
        check(b.left >= pad.left && b.top >= pad.top && b.right <= r.W - pad.right && b.bottom <= r.H - pad.bottom, `${where}: "${l.text}" clears the story's words`);
        check(!cross(b, r.key), `${where}: "${l.text}" clears the key`);
        check(!cross(b, skip), `${where}: "${l.text}" clears Skip to End`);
      }
      for (const p of r.labels) for (const q of r.labels) if (p !== q)
        check(!cross(p.all, q.box), `${where}: "${p.text}" and its leader stay off "${q.text}"`);
    }
    check(!errors.length, `${tag}: no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.log(`traffic-story-callouts-browser-test: ${failures.length} failed`); process.exit(1); }
console.log("traffic-story-callouts-browser-test: all passed");
