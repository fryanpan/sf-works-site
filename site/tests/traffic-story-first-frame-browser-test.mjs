// The through-traffic story's map first shows at the size it keeps (Bryan, 2026-12-14: "Why does
// the map initially flash at the right size, but then resize and get really small?"). The frame's map used to be framed
// for the whole frame when it was made, then refitted to the room the story's words leave once the first step came in.
//
// In Chromium against the live staging site, at each screen size: open Part 1.7, bring the story on screen, and from the
// first moment the frame's map is visible read its zoom each 100 ms for 2.5 s. The zoom may not fall by more than 0.02
// from the first visible frame's.
//
// Run: node tests/traffic-story-first-frame-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or
// STORY_BASE).

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const SIZES = [[1366, 768], [1024, 768], [390, 844]];

const browser = await chromium.launch();
let fail = 0;
for (const [W, H] of SIZES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const tag = `${W}x${H}`;
  try {
    await p.goto(`${BASE}/transportation/safer-streets-whitepaper/part-1/through-traffic/`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => document.querySelector(".fl-on"), null, { timeout: 20000 });
    await p.evaluate(() => document.querySelector(".fl-on").scrollIntoView());
    // the zoom of the frame's map while it is visible, else null
    const read = () => p.evaluate(() => {
      const f = document.querySelector(".fl-on iframe"), d = f && f.contentDocument, el = d && d.querySelector(".tm-map");
      const m = el && [...d.querySelectorAll(".maplibregl-map")].find((x) => x.sfGL);
      if (!m || getComputedStyle(el).visibility === "hidden" || m.sfGL.getZoom() < 1) return null;
      return m.sfGL.getZoom();
    });
    let first = null;
    for (let t = 0; t < 300 && first == null; t++) { first = await read(); if (first == null) await p.waitForTimeout(50); }
    if (first == null) throw new Error("the map never showed");
    let low = first;
    for (let t = 0; t < 25; t++) { await p.waitForTimeout(100); const z = await read(); if (z != null) low = Math.min(low, z); }
    const ok = low >= first - 0.02;
    if (!ok) fail++;
    console.log(`${ok ? "ok  " : "FAIL"} ${tag}: first shown at zoom ${first.toFixed(2)}, lowest after ${low.toFixed(2)}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${tag}: ${e.message.split("\n")[0]}`);
  }
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "the story's map shows at the size it keeps");
process.exit(fail ? 1 : 0);
