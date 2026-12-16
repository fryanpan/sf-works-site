// A Part 1.4 step that moves the crowding map from District 11 to all districts lands in one camera move and then holds
// still (Bryan, 2026-12-14: "when I move from D11 to the all districts map for crowding, it zooms in a bit and bubbles
// resize while I'm trying to read them. Really disruptive!"), and the district bubbles' names and figures are 2 px
// bigger than they were (same day, on the wait map: "font size bigger per district by a bit").
//
// In Chromium against the live staging site, at each screen size: scroll the District 11 step's words onto the
// screen and let the map rest, then scroll the all-districts step's words on. Once the map stops moving, wait 300 ms,
// then read the zoom and every bubble's radius each 100 ms for 2 s: none may change, and the camera may not start a
// second move. The district labels' text size must be at least 11 px (12 on a wide frame), 2 px over the old floor and start.
//
// Run: node tests/muni-step-steady-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or STORY_BASE).

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const FROM = "We use color to show the fraction", TO = "Across the city, riders in some neighborhoods";
const SIZES = [[1366, 768], [1024, 768], [390, 844]];

const browser = await chromium.launch();
let fail = 0;
for (const [W, H] of SIZES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const tag = `${W}x${H}`;
  try {
    await p.goto(`${BASE}/transportation/safer-streets-whitepaper/part-1/transit/`, { waitUntil: "load" });
    await p.waitForFunction(() => document.querySelector(".fl-on .fl-panel"), null, { timeout: 20000 });
    const scrollTo = (w) => p.evaluate((w) => {
      const st = document.querySelectorAll(".fl-on")[0], pn = [...st.querySelectorAll(".fl-panel")].find((e) => e.textContent.includes(w));
      if (!pn) return false;
      const at = pn.previousElementSibling && pn.previousElementSibling.classList.contains("fl-at") && st.classList.contains("fl-narrow") ? pn.previousElementSibling : pn;
      const sc = (function up(e) { for (; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e; } return document.scrollingElement; })(st);
      const top = at.getBoundingClientRect().top, h = pn.getBoundingClientRect().height, view = sc === document.scrollingElement ? innerHeight : sc.getBoundingClientRect().bottom;
      sc.scrollBy(0, top + h - view + 16);
      return true;
    }, w);
    // the map behind the story's frame, with a log of its camera moves
    const probe = () => p.evaluate(() => {
      const f = document.querySelectorAll(".fl-on")[0].querySelector("iframe"), d = f && f.contentDocument;
      const el = d && [...d.querySelectorAll(".maplibregl-map")].filter((e) => e.sfGL && e.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
      if (!el) return null;
      const m = el.sfGL;
      if (!m.__moves) { m.__moves = []; m.on("movestart", () => m.__moves.push(performance.now())); }
      if (!m.getLayer("cc") || !m.getSource("cc")) return { moving: m.isMoving(), zoom: m.getZoom(), radii: [], moves: m.__moves.length, now: performance.now() };
      const z = m.getZoom(), lerp = (a, b) => a + (b - a) * Math.max(0, Math.min(1, (z - 10) / 4));
      const src = m.getSource("cc"), raw = src._data && src._data.geojson ? src._data.geojson : src._data || src.serialize().data || {};
      const feats = raw.features || [];
      // each bubble's drawn radius by the layer's own rule: its laid-out "r", else the zoom's
      const radii = feats.map((f) => { const q = f.properties; return q.r != null ? +q.r : lerp(Math.max(9, 0.3 * Math.sqrt(q.s)), Math.max(13, 1.3 * Math.sqrt(q.s))); });
      const ts = feats.length && feats[0].properties.ts != null ? +feats[0].properties.ts : null;
      return { moving: m.isMoving(), zoom: z, radii, ts, n: feats.length, dist: feats.some((f) => f.properties.dn), moves: m.__moves.length, now: performance.now() };
    });
    const rest = async () => {
      let last = "", still = 0;
      for (let t = 0; t < 60 && still < 4; t++) {
        await p.waitForTimeout(250);
        const s = await probe();
        const k = s && !s.moving ? JSON.stringify([s.zoom.toFixed(4)]) : "";
        still = k && k === last ? still + 1 : 0; last = k;
      }
    };
    if (!(await scrollTo(FROM))) throw new Error(`no panel with "${FROM}"`);
    await p.waitForFunction(() => document.querySelectorAll(".fl-on")[0].querySelector("iframe"), null, { timeout: 20000 });
    await p.waitForTimeout(500); await scrollTo(FROM); await rest();
    const before = await probe();
    if (!(await scrollTo(TO))) throw new Error(`no panel with "${TO}"`);
    // the step's move starts, then ends
    let s = null;
    for (let t = 0; t < 40; t++) { await p.waitForTimeout(100); s = await probe(); if (s.moves > before.moves) break; }
    for (let t = 0; t < 100; t++) { s = await probe(); if (!s.moving) break; await p.waitForTimeout(50); }
    const landed = s.moves;
    await p.waitForTimeout(300);
    const first = await probe(), bad = [];
    for (let t = 0; t < 20; t++) {
      await p.waitForTimeout(100);
      const q = await probe();
      if (Math.abs(q.zoom - first.zoom) > 1e-6) { bad.push(`zoom ${first.zoom.toFixed(3)} -> ${q.zoom.toFixed(3)} at +${300 + 100 * (t + 1)} ms`); break; }
      const moved = q.radii.findIndex((r, i) => Math.abs(r - first.radii[i]) > 0.01);
      if (q.radii.length !== first.radii.length || moved >= 0) { bad.push(`bubble ${moved} radius ${first.radii[moved]} -> ${q.radii[moved]} at +${300 + 100 * (t + 1)} ms`); break; }
    }
    const end = await probe();
    if (end.moves > landed) bad.push(`${end.moves - landed} more camera move(s) after it landed`);
    if (!first.dist) bad.push("the step does not show the district bubbles");
    const minTs = W < 500 ? 11 : 12;
    if (first.ts == null || first.ts < minTs) bad.push(`district label text ${first.ts}px, under ${minTs}px`);
    if (bad.length) fail++;
    console.log(`${bad.length ? "FAIL" : "ok  "} ${tag}: ${bad.length ? bad.join("; ") : `held zoom ${first.zoom.toFixed(2)} and ${first.radii.length} bubble radii for 2 s, labels ${first.ts}px`}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${tag}: ${e.message}`);
  }
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "the district step lands once and holds still");
process.exit(fail ? 1 : 0);
