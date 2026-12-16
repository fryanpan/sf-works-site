// A crowding-map story step with "zoom": "district" frames its district, not the city (Bryan, 2026-12-14, on 1.4's
// "School Trips: Crowding by Home Community": "I thought I changed this story so we start zoomed in and don't do the
// overview until the end"), and names it on the map ("Highlight D9 and add a label for 'District 9'").
//
// In Chromium, at each screen size: open the crowding map as a story frame (src/muni-crowded-trips.mjs, ?story=1&flow),
// set the step's state with the room a wide story's words take, and once the map rests, project District 9's outline.
// It must fill at least 80% of the room's width or height, whichever binds, with its middle in the room's middle third,
// and the "District 9" label must be drawn.
//
// Run: node tests/muni-district-zoom-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or STORY_BASE).

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const STATE = { layer: "areas", group: "school", measure: "crowd", by: "district", district: 9, zoom: "district", box: "top-left" };
const SIZES = [[1366, 768], [1024, 768], [390, 844]];

const browser = await chromium.launch();
let fail = 0;
for (const [W, H] of SIZES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const tag = `${W}x${H}`;
  try {
    await p.goto(`${BASE}/transportation/muni/crowded-trips/?story=1&flow`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => window.ccSetState && [...document.querySelectorAll(".maplibregl-map")].some((e) => e.sfGL && e.sfGL.loaded()), null, { timeout: 30000 });
    // the flow story's padding (flow-story.mjs pad()): its words' column on a wide screen, a tallest-panel band on a phone
    const words = W > 760 ? { top: 72, right: 24, bottom: 30, left: Math.min(454, W - 300) } : { top: 64, right: 12, bottom: 220, left: 12 };
    const padding = W > 760 ? { ...words, right: 280 } : { ...words, top: 70 };
    await p.evaluate(([st, words, padding]) => window.ccSetState(st, { padding, words, duration: 0 }), [STATE, words, padding]);
    await p.waitForTimeout(1500);
    const r = await p.evaluate(() => {
      const e = [...document.querySelectorAll(".maplibregl-map")].filter((x) => x.sfGL && x.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], m = e.sfGL;
      const src = m.getSource("cc-district"), raw = src._data && src._data.geojson ? src._data.geojson : src._data;
      const pts = (raw.geometry.coordinates || []).flat().map((c) => m.project(c));
      const box = { l: Math.min(...pts.map((q) => q.x)), r: Math.max(...pts.map((q) => q.x)), t: Math.min(...pts.map((q) => q.y)), b: Math.max(...pts.map((q) => q.y)) };
      const name = m.getSource("cc-dname"), nr = name._data && name._data.geojson ? name._data.geojson : name._data;
      return { W: e.offsetWidth, H: e.offsetHeight, box, label: (nr.features || []).map((f) => f.properties.name), shown: m.getLayoutProperty("cc-dname", "visibility") !== "none" };
    });
    const room = { l: padding.left, t: padding.top, r: r.W - padding.right, b: r.H - padding.bottom };
    const rw = room.r - room.l, rh = room.b - room.t, bw = r.box.r - r.box.l, bh = r.box.b - r.box.t, fill = Math.max(bw / rw, bh / rh);
    const cx = (r.box.l + r.box.r) / 2, cy = (r.box.t + r.box.b) / 2;
    const centred = cx > room.l + rw / 3 && cx < room.r - rw / 3 && cy > room.t + rh / 3 && cy < room.b - rh / 3;
    const bad = [];
    if (fill < 0.8) bad.push(`District 9 fills ${Math.round(fill * 100)}%`);
    if (!centred) bad.push("District 9 is off the room's middle");
    if (!r.label.includes("District 9") || !r.shown) bad.push(`no "District 9" label (${r.label.join(", ")})`);
    if (bad.length) fail++;
    console.log(`${bad.length ? "FAIL" : "ok  "} ${tag}: District 9 ${Math.round(bw)}x${Math.round(bh)} in room ${Math.round(rw)}x${Math.round(rh)}, ${Math.round(fill * 100)}%${bad.length ? " - " + bad.join("; ") : ""}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${tag}: ${e.message.split("\n")[0]}`);
  }
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "a district step frames its district");
process.exit(fail ? 1 : 0);
