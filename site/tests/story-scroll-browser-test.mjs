// How a scroll story moves from step to step (src/safety-map/frame-story.mjs stepScroll, which the board's MapStory
// copies word for word: tests/story-box-test.mjs). Bryan, 2026-12-09: "It takes too much work to scroll from one to
// the next. There's a big gap between when I start scrolling and when things start happening ... Card fading out. Next
// transition starting, but still snap for a second or two when I reach the next part and have some momentum", "if I
// let go while it's moving it keeps moving", and "Make the text box dynamically resize for story content".
//
// Run: node tests/story-scroll-browser-test.mjs   (Chromium; no map and no network)
import { chromium } from "playwright";
import { STORY_HEAD } from "../src/safety-map/story.mjs";
import { frameStoryGlue, FRAME_STORY_CSS } from "../src/safety-map/frame-story.mjs";
import http from "node:http";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };
const words = ["<p>Short first step.</p>", `<p>${"A long second step. ".repeat(24)}</p>`, "<p>Short third step.</p>", "<p>The last step.</p>"];
const css = STORY_HEAD.slice(STORY_HEAD.lastIndexOf("<style>", STORY_HEAD.indexOf(".sm-story-steps {")));
const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0; } .filler { height: 1500px; } .stage iframe { width: 100%; height: 100%; border: 0; pointer-events: none; }</style>${css}${FRAME_STORY_CSS}
<p class="filler">Above.</p>
<div class="sm-story" data-story="t" data-frame="/frame"><div class="sm-story-graphic"><div class="stage" style="position:absolute;inset:0"></div></div>
<div class="sm-story-steps">${words.map((w, i) => `<div class="sm-step" data-state='{"n":${i}}'><div class="sm-step-card">${w}</div></div>`).join("")}</div></div>
<p class="filler" id="after">Below.</p>
${frameStoryGlue({ story: "t", stage: ".stage", src: "data-frame", title: "Map", state: "t:state", ready: "t:ready", idle: "t:idle" })}`;
const FRAME = `<script>window.got = []; addEventListener("message", (e) => got.push({ n: e.data.state.n, t: Date.now() })); parent.postMessage({ type: "t:ready" }, "*");</script>`;
const server = http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(q.url === "/frame" ? FRAME : html); });
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const at = (page) => page.evaluate(() => ({
  step: [...document.querySelectorAll(".sm-step")].findIndex((s) => s.classList.contains("is-active")),
  top: Math.round(document.querySelectorAll(".sm-step")[Math.max(0, [...document.querySelectorAll(".sm-step")].findIndex((s) => s.classList.contains("is-active")))].getBoundingClientRect().top),
  opacity: +document.querySelector(".fs-words").style.opacity || 1,
  box: document.querySelector(".fs-words").getBoundingClientRect().height,
  map: Math.round(document.querySelector(".sm-story-graphic").getBoundingClientRect().top),
}));
const arrive = async (page) => { await page.evaluate(() => scrollBy(0, document.querySelector(".sm-step").getBoundingClientRect().top)); await page.waitForTimeout(500); };
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await arrive(page);
  await page.mouse.move(700, 300);
  let s = await at(page);
  check(s.step === 0 && Math.abs(s.top) <= 1, `the story opens on step 1 (${JSON.stringify(s)})`);
  await page.mouse.wheel(0, 20); await page.waitForTimeout(80);
  s = await at(page);
  check(s.step === 0 && s.opacity < 0.95, `the card starts to fade on the first 20 px of scroll (opacity ${s.opacity})`);
  await page.mouse.wheel(0, 50); await page.waitForTimeout(120);
  s = await at(page);
  const sent = await page.frames()[1].evaluate(() => window.got.at(-1));
  check(s.step === 1 && sent.n === 1, `70 px of scroll, and letting go, starts the next step and its map (step ${s.step + 1}, map ${sent.n + 1})`);
  for (let i = 0; i < 25; i++) { await page.mouse.wheel(0, Math.round(140 * 0.9 ** i) + 1); await page.waitForTimeout(40); }
  s = await at(page);
  check(s.step === 1 && s.map === 0, `a scroll's momentum holds on that step, with the map pinned (step ${s.step + 1}, map top ${s.map})`);
  await page.waitForTimeout(1300);
  s = await at(page);
  check(s.step === 1 && Math.abs(s.top) <= 1 && s.opacity === 1, `it comes to rest on the step (${JSON.stringify(s)})`);
  await page.mouse.wheel(0, 100); await page.waitForTimeout(150);
  check((await at(page)).step === 2, "the next scroll starts the next step at once");
  await page.waitForTimeout(1300);
  await page.mouse.wheel(0, -100); await page.waitForTimeout(150);
  check((await at(page)).step === 1, "and a scroll up goes back one");
  await page.waitForTimeout(1300);
  await page.mouse.wheel(0, 20); await page.waitForTimeout(700);
  s = await at(page);
  check(s.step === 1 && s.opacity === 1 && Math.abs(s.top) <= 1, `a nudge that stops short settles back on its step (${JSON.stringify(s)})`);
  for (let i = 0; i < 2; i++) { await page.click(".fs-next"); await page.waitForTimeout(150); }
  check((await at(page)).step === 3, "two quick clicks on Next go two steps");
  await page.waitForTimeout(1200);
  for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(80); }
  check(await page.evaluate(() => document.querySelector(".sm-story").getBoundingClientRect().bottom < 400), "the reader scrolls on out of the last step");
  for (let i = 0; i < 160; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(80); }
  check(await page.evaluate(() => document.querySelector(".sm-story").getBoundingClientRect().top > 100), "and back up through the story and out of the top");
  check(!errors.length, `no script errors ${errors.join("; ")}`);
  await page.close();

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  await p.goto(url);
  await arrive(p);
  const cdp = await ctx.newCDPSession(p);
  if (process.env.DBG) await p.evaluate(() => { for (const k of ["touchstart","touchmove","touchend","touchcancel","scroll","scrollend"]) addEventListener(k, () => console.log(k, scrollY, performance.now() | 0)); });
  if (process.env.DBG) p.on("console", (m) => console.log(m.text()));
  const short = (await at(p)).box;
  // A finger's drag: down, a few moves, up.
  const swipe = async (y) => {
    const point = (dy) => ({ touchPoints: [{ x: 195, y: 420 + dy }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", ...point(0) });
    for (let i = 1; i <= 8; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", ...point(y * i / 8) }); await p.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(-160); await p.waitForTimeout(1600);
  s = await at(p);
  check(s.step === 1 && Math.abs(s.top) <= 1, `phone: one short swipe goes one step and rests there (${JSON.stringify(s)})`);
  check(s.box > short + 100, `phone: the card is as tall as its own step's words (short step ${Math.round(short)} px, long step ${Math.round(s.box)} px)`);
  await swipe(-400); await p.waitForTimeout(1800);
  s = await at(p);
  check(s.step === 2 && s.map === 0, `phone: a long hard swipe also goes one step (${JSON.stringify(s)})`);
  check(Math.abs(s.box - short) < 12, `phone: the card shrinks back for a short step (${Math.round(s.box)} px)`);
} finally { await browser.close(); server.close(); }
if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
