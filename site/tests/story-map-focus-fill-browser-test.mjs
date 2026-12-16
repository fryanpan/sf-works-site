// Every step and state of every Part 1 map story frames what it draws so that it fills the map (Bryan, 2026-12-14:
// "I keep asking for maps to zoom the correct amount, and they don't", then "Please have all maps depend on a component
// that zooms the region in focus to fill the screen as much as possible, and it's okay to be behind the text boxes").
// The component is sfMap's story fit (src/maplibre.mjs, storyPad): in a story frame every fit fills 90% of the whole
// frame, across or down, whichever binds, with no room kept for the words or a key.
//
// In Chromium against the live staging site, at 1366x768 and 390x844, for each story on each Part 1 map page: scroll
// each of its panels onto the screen in turn, wait for the map to stop, and take the region its last fit framed (the
// map element's sfFocus; a pair step's small maps' too). Its box on the screen must reach at least 88% of the whole
// frame's width or of its height, whichever binds, and must not run more than 5% off the frame. A view with a slide up
// or the small-multiples grid shows no map to measure and is skipped. A camera set by zoom, or without the story fit,
// fails unless it is a deliberate close-up (zoom 15 or more, the comfort story's corner), which is listed.
//
// Run: [STORY_SHOTS=dir] [STORY_ONLY=transit,comfort] [STORY_SIZES=1366x768] node tests/story-map-focus-fill-browser-test.mjs [base],
// base defaulting to http://127.0.0.1:8765 (or STORY_BASE). Needs Playwright's Chromium and the network.

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const PAGES = ["comfort", "convenience", "transit", "injuries", "through-traffic"].filter((p) => !process.env.STORY_ONLY || process.env.STORY_ONLY.split(",").includes(p));
const SIZES = (process.env.STORY_SIZES || "1366x768,390x844").split(",").map((s) => s.split("x").map(Number));
const MIN = 0.88, SPILL = 0.05, CLOSE = 15;
const SF = [[-122.515, 37.705], [-122.355, 37.835]];

const browser = await chromium.launch();
let fail = 0, seen = 0;
const fails = [], exempt = [];
for (const [W, H] of SIZES) for (const page of PAGES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  try {
    await p.goto(`${BASE}/transportation/safer-streets-whitepaper/part-1/${page}/`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => document.querySelector(".fl-on .fl-panel"), null, { timeout: 20000 });
  } catch (e) { fail++; fails.push(`${page} ${W}x${H}: ${e.message.split("\n")[0]}`); console.log(`FAIL ${page} ${W}x${H}: ${e.message.split("\n")[0]}`); await p.close(); continue; }
  const panels = await p.evaluate(() => [...document.querySelectorAll(".fl-on")].map((st) => [...st.querySelectorAll(".fl-panel")].map((e) => e.textContent.replace(/\s+/g, " ").trim().slice(0, 60))));
  for (let s = 0; s < panels.length; s++) for (let i = 0; i < panels[s].length; i++) {
    const words = panels[s][i];
    // the panel's foot just inside the screen's foot: its beat is the one showing
    const scrollTo = () => p.evaluate(([s, i]) => {
      const st = document.querySelectorAll(".fl-on")[s], pn = st.querySelectorAll(".fl-panel")[i];
      const at = pn.previousElementSibling && pn.previousElementSibling.classList.contains("fl-at") && st.classList.contains("fl-narrow") ? pn.previousElementSibling : pn;
      const sc = (function up(e) { for (; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e; } return document.scrollingElement; })(st);
      const top = at.getBoundingClientRect().top, h = pn.getBoundingClientRect().height, view = sc === document.scrollingElement ? innerHeight : sc.getBoundingClientRect().bottom;
      sc.scrollBy(0, top + h - view + 16);
    }, [s, i]);
    let res;
    try {
      await scrollTo();
      await p.waitForFunction((s) => document.querySelectorAll(".fl-on")[s].querySelector("iframe"), s, { timeout: 20000 });
      await p.waitForTimeout(400);
      await scrollTo();
      let last = "", still = 0;
      for (let t = 0; t < 40 && still < 4; t++) {
        await p.waitForTimeout(300);
        const cam = await p.evaluate((s) => {
          const f = document.querySelectorAll(".fl-on")[s].querySelector("iframe"), d = f && f.contentDocument;
          const ms = d ? [...d.querySelectorAll(".maplibregl-map")].filter((e) => e.sfGL && e.offsetWidth) : [];
          if (!ms.length) return "none";
          return ms.every((m) => m.sfGL.loaded() && !m.sfGL.isMoving()) ? JSON.stringify(ms.map((m) => [m.sfGL.getCenter(), m.sfGL.getZoom(), m.offsetWidth])) : "";
        }, s);
        still = cam && cam === last ? still + 1 : 0;
        last = cam;
      }
      await p.waitForTimeout(600);
      res = await p.evaluate(([s, SF]) => {
        const st = document.querySelectorAll(".fl-on")[s], f = st.querySelector("iframe"), g = f.getBoundingClientRect(), d = f.contentDocument;
        if (st.querySelector(".fl-slide.fl-up")) return { skip: "slide" };
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[hidden]") && +getComputedStyle(e).opacity !== 0; };
        const multi = d.querySelector("#multi");
        if (multi && vis(multi)) return { skip: "grid" };
        const frame = { l: 0, t: 0, r: g.width, b: g.height };
        // the region the map's last fit framed (sfMap's story fit records it on the map's element), on the screen
        const boxOf = (e) => {
          const b = e.sfFocus, r = e.getBoundingClientRect();
          if (!b) return null;
          const w = b.length === 4 ? [[b[0], b[1]], [b[2], b[3]]] : b;
          const a = e.sfGL.project([Math.min(w[0][0], w[1][0]), Math.max(w[0][1], w[1][1])]), c = e.sfGL.project([Math.max(w[0][0], w[1][0]), Math.min(w[0][1], w[1][1])]);
          return { l: r.left + a.x, t: r.top + a.y, r: r.left + c.x, b: r.top + c.y };
        };
        const panes = [...d.querySelectorAll(".cct-pane .glmap")].filter((e) => e.sfGL && vis(e));
        const maps = panes.length ? panes : [[...d.querySelectorAll(".maplibregl-map")].filter((e) => e.sfGL && vis(e)).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0]].filter(Boolean);
        if (!maps.length) return { skip: "no map" };
        const zoom = maps[0].sfGL.getZoom();
        if (maps.some((e) => e.sfFocus === undefined)) return { frame, zoom, nofit: true };
        if (maps.some((e) => e.sfFocus === null)) return { frame, zoom, hand: true };
        const boxes = maps.map(boxOf);
        return { frame, zoom, what: panes.length ? "pair" : "focus", box: { l: Math.min(...boxes.map((b) => b.l)), t: Math.min(...boxes.map((b) => b.t)), r: Math.max(...boxes.map((b) => b.r)), b: Math.max(...boxes.map((b) => b.b)) } };
      }, [s, SF]);
    } catch (e) { res = { err: e.message.split("\n")[0] }; }
    const name = `${page} story ${s} panel ${i} "${words}" ${W}x${H}`;
    if (res.err) { fail++; fails.push(`${name}: ${res.err}`); console.log(`FAIL ${name}: ${res.err}`); continue; }
    if (res.skip) { console.log(`skip ${name}: ${res.skip}`); continue; }
    if (res.nofit || res.hand) {
      const why = res.nofit ? "camera set without the story fit" : "camera set by zoom";
      if (res.zoom >= CLOSE) { exempt.push(`${name}: close-up, zoom ${res.zoom.toFixed(2)}`); console.log(`exempt ${name}: close-up, zoom ${res.zoom.toFixed(2)}`); continue; }
      fail++; fails.push(`${name}: ${why} (zoom ${res.zoom.toFixed(2)})`); console.log(`FAIL ${name}: ${why} (zoom ${res.zoom.toFixed(2)})`);
      if (process.env.STORY_SHOTS) await p.screenshot({ path: `${process.env.STORY_SHOTS}/${page}-${s}-${i}-${W}x${H}.png` });
      continue;
    }
    seen++;
    const fw = res.frame.r - res.frame.l, fh = res.frame.b - res.frame.t;
    const cl = { l: Math.max(res.box.l, 0), t: Math.max(res.box.t, 0), r: Math.min(res.box.r, fw), b: Math.min(res.box.b, fh) };
    const fill = Math.max((cl.r - cl.l) / fw, (cl.b - cl.t) / fh);
    const spill = Math.max(-res.box.l / fw, -res.box.t / fh, (res.box.r - fw) / fw, (res.box.b - fh) / fh, 0);
    const line = `${res.what} ${Math.round(res.box.r - res.box.l)}x${Math.round(res.box.b - res.box.t)} in frame ${Math.round(fw)}x${Math.round(fh)}, fills ${Math.round(fill * 100)}%${spill > 0.005 ? `, ${Math.round(spill * 100)}% off the frame` : ""}${res.zoom != null ? ` (zoom ${res.zoom.toFixed(2)})` : ""}`;
    const bad = fill < MIN || spill > SPILL;
    if (bad) { fail++; fails.push(`${name}: ${line}`); }
    console.log(`${bad ? "FAIL" : "ok  "} ${name}: ${line}`);
    if (process.env.STORY_SHOTS && bad) await p.screenshot({ path: `${process.env.STORY_SHOTS}/${page}-${s}-${i}-${W}x${H}.png` });
  }
  await p.close();
}
await browser.close();
console.log(`\n${seen} views measured; ${exempt.length} close-ups exempt; ${fails.length} failed`);
fails.forEach((f) => console.log("  FAIL " + f));
if (!seen) { console.log("FAIL no view measured"); process.exit(1); }
process.exit(fails.length ? 1 : 0);
