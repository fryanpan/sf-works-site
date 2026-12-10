#!/usr/bin/env node
// The comfort map's story step with a corner and panel: true (Part 1's Stockton and Broadway card) shows the corner's
// details on a phone as well as on a laptop (Bryan, 2026-12-09, on the board's comfort story: "No details in mobile
// view of Stockton and Broadway?").
//
// The map is framed as the story frames it and sent the step's state by postMessage from its parent, with the padding
// the story sends: on a laptop the words' box on the left, on a phone the box at the foot of the frame. At both widths:
//
//   - the corner's panel shows, with its name, its walking grade and the street imagery;
//   - nothing covers the content: the panel stays clear of the story's words, the story key stays clear of the panel,
//     and the picked corner lands on the map where neither the panel nor the words cover it (tool UX Fail Check 4).
//
// The page is rendered by the site's own page module. Run: node tests/comfort-story-phone-panel-browser-test.mjs.
// SHOTS=<folder> writes a screenshot at each width. Needs Playwright's Chromium.

import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.env.SHOTS || "";
const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const add = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
add(comfort.path + "/", await comfort.render(), "text/html; charset=utf-8");
for (const pg of await comfort.pages()) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
// The story's frame: the map in an iframe of the given size (headless Chrome ignores window widths under about 500 px,
// so a phone is a 390 px frame), with a stand-in for the story's words box where the story puts it.
add("/frame/", `<!doctype html><style>html,body{margin:0}iframe{display:block;border:0}#words{position:absolute;background:rgba(255,255,255,.92);border:1px solid #4b6584;border-radius:8px;box-sizing:border-box;padding:10px 12px;font:14px/1.45 system-ui}</style><iframe id="f"></iframe><div id="words"></div>`);
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port;

let failures = 0;
function check(ok, what) { if (!ok) failures++; console.log((ok ? "  ok   " : "  FAIL ") + what); }

// Part 1's Stockton and Broadway step, as site/content/transportation/safer-streets-whitepaper/part-1/comfort.mdx has it.
const PT = [-122.40864, 37.79766];
const STATE = { mode: "walk", d: 3, corner: PT, panel: true, camera: { center: PT, zoom: 17 } };
const WORDS = "For example, for someone walking north on Stockton, one of the most important streets for local residents in Chinatown, crossing Broadway is precarious. Broadway has high traffic volumes, 4 lanes to walk across, and not enough time on the traffic signal for senior citizens or kids who walk slowly.";
// The words' box and the padding map-story.mjs sends: wide, a 320 px box at the middle left; narrow (under 640 px), a
// box across the foot (pad() and boxPad() there).
const PROFILES = [
  { label: "1366x768", w: 1366, h: 768, box: { left: 16, top: 768 / 2 - 110, width: 320, height: 220 }, pad: { top: 70, right: 20, bottom: 24, left: 16 + 320 + 24 } },
  { label: "390x700 phone", w: 390, h: 700, box: { left: 10, top: 700 - 12 - 260, width: 370, height: 260 }, pad: { top: 60, right: 10, bottom: 260 + 24, left: 10 } },
  // a short phone frame with the story's box as tall as the site draws it at 390 wide (about 380 px, its tallest step)
  { label: "390x667 phone, tall words", w: 390, h: 667, box: { left: 10, top: 667 - 12 - 380, width: 370, height: 380 }, pad: { top: 60, right: 10, bottom: 380 + 24, left: 10 } },
];

const inside = (p, r) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const browser = await chromium.launch();
try {
  for (const prof of PROFILES) {
    const page = await browser.newPage({ viewport: { width: Math.max(prof.w, 520), height: prof.h } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(BASE + "/frame/");
    await page.evaluate(({ prof, url, words }) => {
      const f = document.getElementById("f"), b = document.getElementById("words");
      f.style.width = prof.w + "px"; f.style.height = prof.h + "px";
      Object.assign(b.style, { left: prof.box.left + "px", top: prof.box.top + "px", width: prof.box.width + "px", height: prof.box.height + "px" });
      b.textContent = words;
      f.src = url;
    }, { prof, url: BASE + comfort.path + "/?story", words: WORDS });
    const fr = await (await page.waitForSelector("#f")).contentFrame();
    await fr.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
    // Sent as the story sends it, from the frame's parent; answered with sfworks:comfort-idle once drawn.
    const idle = await page.evaluate(({ state, pad }) => new Promise((ok) => {
      const f = document.getElementById("f");
      const on = (e) => { if (e.data && e.data.type === "sfworks:comfort-idle") { removeEventListener("message", on); ok(true); } };
      addEventListener("message", on);
      setTimeout(() => ok(false), 60000);
      f.contentWindow.postMessage({ type: "sfworks:comfort-state", state, pad, cover: null, duration: 0 }, "*");
    }), { state: STATE, pad: prof.pad });
    check(idle, `${prof.label}: the Stockton and Broadway step draws and says it is idle`);
    await fr.waitForSelector("#panel .dv-head h3", { timeout: 30000 }).catch(() => {});
    await fr.waitForTimeout(800);
    const r = await fr.evaluate((pt) => {
      const P = document.getElementById("panel"), map = document.getElementById("map").sfGL;
      const box = (el) => { if (!el) return null; const q = el.getBoundingClientRect(); return { left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width, height: q.height }; };
      const shown = (el) => !!el && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden" && el.getClientRects().length > 0;
      const head = P.querySelector(".dv-head"), img = P.querySelector(".dv-img"), key = document.getElementById("skey");
      const c = map.project(pt), mr = map.getContainer().getBoundingClientRect();
      return {
        W: innerWidth, H: innerHeight, panelShown: shown(P), panel: box(P), name: (P.querySelector(".dv-head h3") || {}).textContent || "",
        grade: (P.querySelector(".wgrade") || {}).textContent || "", head: box(head), img: box(img),
        imgThing: !!(img && img.querySelector("iframe, img, .mly-b, a")), keyShown: shown(key), key: box(key),
        corner: { x: c.x + mr.left, y: c.y + mr.top },
      };
    }, PT);
    const wordsBox = { left: prof.box.left, top: prof.box.top, right: prof.box.left + prof.box.width, bottom: prof.box.top + prof.box.height };
    check(r.panelShown && r.panel.width > 0 && r.panel.height > 0, `${prof.label}: the corner's details panel shows (${r.panel ? Math.round(r.panel.width) + "x" + Math.round(r.panel.height) : "none"})`);
    check(/Stockton/.test(r.name) && /Broadway/.test(r.name), `${prof.label}: the panel names the corner ("${r.name}")`);
    check(/^[A-F]$/.test(r.grade) && r.head && r.panel && r.head.bottom <= r.panel.bottom + 1, `${prof.label}: its walking grade shows in the panel ("${r.grade}")`);
    check(r.imgThing && r.img && r.panel && r.img.height > 40 && r.img.top < r.panel.bottom - 40, `${prof.label}: its street imagery shows in the panel`);
    check(r.panel && r.panel.right <= r.W + 1 && r.panel.bottom <= r.H + 1 && r.panel.left >= -1 && r.panel.top >= -1, `${prof.label}: the panel sits inside the frame`);
    check(r.panel && !overlap(r.panel, wordsBox), `${prof.label}: the panel stays clear of the story's words`);
    check(!r.keyShown || !overlap(r.key, r.panel), `${prof.label}: the story key stays clear of the panel`);
    const clear = r.panel && !inside(r.corner, r.panel) && !inside(r.corner, wordsBox) && !(r.keyShown && inside(r.corner, r.key)) &&
      r.corner.x > 0 && r.corner.x < r.W && r.corner.y > 0 && r.corner.y < r.H;
    check(clear, `${prof.label}: the corner lands on the map clear of the panel, the key and the words (at ${Math.round(r.corner.x)}, ${Math.round(r.corner.y)})`);
    check(!errors.length, `${prof.label}: no script errors (${errors.slice(0, 2).join("; ")})`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `comfort-story-stockton-${prof.w}x${prof.h}.png`), clip: { x: 0, y: 0, width: prof.w, height: prof.h } });
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures) { console.log(`comfort-story-phone-panel-browser-test: ${failures} failed`); process.exit(1); }
console.log("comfort-story-phone-panel-browser-test: all passed");
