// The 511 line over Part 1.4's crowding stories covers nothing (511 Data Disseminator Agreement §5(b) wants "Data
// provided by 511.org" beside the data; src/attribution-511.mjs). In story mode Who Rides Standing-Room Buses hides its
// caption, so its script moves the line into the map's credit line (src/muni-crowded-trips.mjs).
//
// In Chromium against the dev server, at 1366x768, 390x844 and 390x667, with each step's text box at rest: the line is
// on screen, inside the map's attribution control, and overlaps no step text box, map key, map title, label, marker or
// other map control.
//
// Run: node tests/story-511-line-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or STORY_BASE).
// Needs Playwright's Chromium.

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const SIZES = [[1366, 768], [390, 844], [390, 667]];
const failures = [];
const check = (ok, msg) => { if (!ok) { failures.push(msg); console.log(`FAIL ${msg}`); } };
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const browser = await chromium.launch();
let seen = 0;
for (const [W, H] of SIZES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  try {
    await p.goto(`${BASE}/transportation/safer-streets-whitepaper/part-1/transit/`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => document.querySelector(".fl-panel, .sm-step-card"), null, { timeout: 30000 });
  } catch (e) { check(false, `transit ${W}x${H}: ${e.message.split("\n")[0]}`); await p.close(); continue; }
  const n = await p.evaluate(() => document.querySelectorAll(".fl-panel, .sm-step-card").length);
  for (let i = 0; i < n; i++) {
    // the box at rest: its foot 12 px above the screen's on a phone (flow-story's snap), mid-screen on a laptop
    await p.evaluate(([i, phone]) => {
      const r = document.querySelectorAll(".fl-panel, .sm-step-card")[i].getBoundingClientRect();
      scrollTo(0, scrollY + (phone ? r.bottom - (innerHeight - 12) : r.top - innerHeight * 0.4));
    }, [i, W < 700]);
    await p.waitForTimeout(2500);
    for (const f of p.frames().filter((x) => x.url().includes("crowded-trips"))) {
      const box = await (await f.frameElement()).boundingBox();
      if (!box || box.y >= H || box.y + box.height <= 0) continue;
      const inner = await f.evaluate(() => {
        const R = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { x: r.left, y: r.top, w: r.width, h: r.height, on: cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0 }; };
        const a = document.querySelector(".attr-511");
        if (!a) return null;
        const others = [...document.querySelectorAll(".map-title, [class*=key], [class*=legend], [class*=label], [class*=callout], [class*=badge], .maplibregl-marker, .maplibregl-ctrl")]
          .filter((e) => !e.contains(a) && !a.contains(e)).map((e) => ({ what: String(e.className).split(" ")[0], ...R(e) })).filter((o) => o.on);
        return { a: R(a), inCredit: !!a.closest(".maplibregl-ctrl-attrib"), iw: innerWidth, ih: innerHeight, others };
      });
      const where = `transit ${W}x${H} step ${i}`;
      if (!inner) { check(false, `${where}: no 511 line in the story frame`); continue; }
      seen++;
      const sx = box.width / inner.iw, sy = box.height / inner.ih;
      const at = (o) => ({ x: box.x + o.x * sx, y: box.y + o.y * sy, w: o.w * sx, h: o.h * sy });
      const A = at(inner.a);
      check(inner.a.on && A.y >= 0 && A.y + A.h <= H + 1, `${where}: the 511 line isn't on screen`);
      check(inner.inCredit, `${where}: the 511 line isn't on the map's credit line`);
      for (const o of inner.others) check(!hit(A, at(o)), `${where}: the 511 line covers the map's ${o.what}`);
      const boxes = await p.evaluate(() => [...document.querySelectorAll(".fl-panel, .sm-step-card")]
        .filter((e) => +getComputedStyle(e).opacity > 0.1).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
      check(!boxes.some((b) => b.w > 0 && hit(A, b)), `${where}: a step text box covers the 511 line`);
    }
  }
  await p.close();
}
await browser.close();
check(seen > 0, "no story frame with the 511 line was checked");
console.log(`\n${seen} story views checked; ${failures.length} failed`);
if (failures.length) process.exit(1);
