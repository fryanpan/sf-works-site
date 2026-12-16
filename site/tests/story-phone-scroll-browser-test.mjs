#!/usr/bin/env node
// On a phone a story's text boxes scroll with the reader's finger and fade near the top (Bryan, 2026-12-15, on an
// iPhone: "Instead of having text boxes snap, can you please have them scroll — the lack of feedback when I scroll is
// disturbing. But if you want the text boxes to be less disruptive, have them start fading once the bottom edge gets
// 1/4 way up the phone screen.").
//
// The site's own story script (src/safety-map/flow-story.mjs's glue, which runs
// content/.../components/flow-story.mjs) on a page of four steps, in Chromium at 390 by 844 with touch on:
//   - no text box is pinned (position: sticky), and the page has no scroll snapping;
//   - a one-finger drag moves the page by about the drag's own distance, in small steps with no jump, and the box on
//     screen moves up by just what the page moved, so it follows the finger;
//   - a box is whole until its foot is a quarter of the way up the screen, then fades in proportion, and is gone
//     (hidden) once its foot is three quarters of the way up.
//
// Run: node tests/story-phone-scroll-browser-test.mjs. Needs Playwright's Chromium; no network.
import http from "node:http";
import { chromium } from "playwright";
import { flowStoryGlue, FLOW_STORY_CSS } from "../src/safety-map/flow-story.mjs";

const steps = [1, 2, 3, 4].map((n) => `<div class="sm-step" data-state='{"n":${n}}'><div class="sm-step-card"><p>Step ${n}. A sentence or two of the story's words, about as long as a short step, so the box is a few lines tall on a phone.</p></div></div>`).join("");
const PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${FLOW_STORY_CSS}
<style>body{margin:0;font:16px/1.5 system-ui} .filler{height:900px;background:#eee} .sm-story-graphic{background:#cdd}</style></head><body>
<div class="filler">Before the story</div>
<div class="sm-story" data-story="t" data-t-frame="/blank"><div class="sm-story-graphic"><div class="t-stage"></div></div><div class="sm-story-steps">${steps}</div></div>
<div class="filler">After the story</div>
${flowStoryGlue({ story: "t", stage: ".t-stage", src: "data-t-frame", title: "map", state: "t:state", ready: "t:ready", idle: "t:idle" })}
</body></html>`;
const server = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(q.url === "/blank" ? "<!doctype html><body></body>" : PAGE); }).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));

let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const W = 390, H = 844;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForSelector(".fl-on.fl-narrow .fl-panel");
  const sticky = await page.evaluate(() => [...document.querySelectorAll(".fl-panel")].filter((p) => getComputedStyle(p).position === "sticky").length);
  check(sticky === 0, `no text box is pinned to the screen (${sticky} sticky)`);
  const snap = await page.evaluate(() => [document.documentElement, document.body].map((e) => getComputedStyle(e).scrollSnapType).filter((v) => v && v !== "none"));
  check(snap.length === 0, `the page has no scroll snapping (${snap.join(", ") || "none"})`);

  // where the first box's foot would be with the page scrolled to y, and the scroll that puts its foot at f of the screen
  const foot0 = await page.evaluate(() => { const p = document.querySelector(".fl-panel"); return p.getBoundingClientRect().bottom + scrollY; });
  const toFoot = (f) => Math.round(foot0 - f * H);

  // Whether this browser scrolls for a synthetic touch drag at all: a drag over the plain page above the story. Linux
  // CI's headless Chromium doesn't, and there the page is moved by script, 120 px at a time, in place of the finger.
  const cdp = await ctx.newCDPSession(page);
  const drag = () => cdp.send("Input.synthesizeScrollGesture", { x: 200, y: 600, yDistance: -120, gestureSourceType: "touch", speed: 600, preventFling: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await drag(); await page.waitForTimeout(250);
  const touch = (await page.evaluate(() => scrollY)) > 60;
  if (!touch) console.log("note: this browser doesn't scroll for a synthetic touch drag, so the page is scrolled by script");

  // A drag: start with the first box whole near the screen's foot, then drag up 120 px at a time
  await page.evaluate((y) => window.scrollTo(0, y), toFoot(0.95));
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.__ys = []; addEventListener("scroll", () => window.__ys.push(scrollY), { passive: true }); });
  for (let k = 0; k < 4; k++) {
    const before = await page.evaluate(() => ({ y: scrollY, box: document.querySelector(".fl-panel").getBoundingClientRect().top }));
    if (touch) await drag(); else await page.evaluate(() => window.scrollBy(0, 120));
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => ({ y: scrollY, box: document.querySelector(".fl-panel").getBoundingClientRect().top }));
    const moved = after.y - before.y, boxUp = before.box - after.box;
    check(moved > 60 && moved <= 150, `drag ${k + 1}: the page moved ${moved} px for a 120 px drag`);
    check(Math.abs(boxUp - moved) <= 2, `drag ${k + 1}: the box moved up ${Math.round(boxUp)} px with it`);
  }
  const ys = await page.evaluate(() => window.__ys);
  const jump = ys.slice(1).reduce((m, y, i) => Math.max(m, Math.abs(y - ys[i])), 0);
  check(ys.length >= 4 && jump <= 120, `the page moved in ${ys.length} small steps, the largest ${jump} px, no jump`);

  // The fade: whole with its foot at 90% and 76% of the screen down, then in proportion, gone at 24% and above
  for (const f of [0.9, 0.76, 0.6, 0.5, 0.35, 0.24, 0.1]) {
    await page.evaluate((y) => window.scrollTo(0, y), toFoot(f));
    await page.waitForTimeout(150);
    const r = await page.evaluate(() => { const p = document.querySelector(".fl-panel"), c = getComputedStyle(p); return { foot: p.getBoundingClientRect().bottom, op: +c.opacity, vis: c.visibility }; });
    const at = r.foot / H, want = Math.max(0, Math.min(1, (at - 0.25) / 0.5));
    check(Math.abs(at - f) < 0.01, `foot asked at ${f * 100}% of the screen is at ${(at * 100).toFixed(1)}% (the box scrolls, not pinned)`);
    check(Math.abs(r.op - want) < 0.03 && (want > 0 ? r.vis === "visible" : r.vis === "hidden"), `foot at ${(at * 100).toFixed(0)}%: opacity ${r.op.toFixed(2)}, ${r.vis} (want ${want.toFixed(2)})`);
  }
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
if (fail) { console.error(`story-phone-scroll-browser-test: ${fail} failed`); process.exit(1); }
console.log("story-phone-scroll-browser-test: pass");
