// Every citywide tool opens on San Francisco and Treasure Island filling 90% of its map's room (Bryan, 2026-12-14:
// "please do this for all other city level maps. Map needs to be zoomed in so the focus area (in this case all of SF)
// should take up 90% of the width or height, whichever comes first so that the whole city is visible, but also it's
// as zoomed in as possible while achieving that."). The rule lives in sfMap.create (src/maplibre.mjs: isCity,
// cityFit), so a new map gets it too.
//
// In Chromium, at each screen size: open each tool with no view in its address, wait for its map to rest, and project
// the city's box (west -122.515, south 37.705, east -122.355, north 37.835) onto the screen. The room is the map less
// any panel down one whole side or across its whole top or foot (60% of the map's length or more); a key or a button
// in a corner may sit over the city's edge. The city's box must reach at least 88% of the room's width or height,
// whichever binds, and lie inside the map.
//
// Run: [STORY_SHOTS=dir] node tests/tool-city-fit-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765
// (or STORY_BASE).

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const SF = [[-122.515, 37.705], [-122.355, 37.835]];
const MIN = 0.88, SLACK = 12;
const TOOLS = ["comfort-map", "convenience-map", "side-street-traffic", "street-safety", "muni/crowded-trips"]
  .filter((t) => !process.env.TOOL_ONLY || process.env.TOOL_ONLY.split(",").includes(t));
const SIZES = [[1366, 768], [1024, 768], [390, 844]];

const browser = await chromium.launch();
let fail = 0;
for (const [W, H] of SIZES) for (const tool of TOOLS) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const tag = `${tool} ${W}x${H}`;
  try {
    await p.goto(`${BASE}/transportation/${tool}/`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => document.querySelector("#multi") || [...document.querySelectorAll(".maplibregl-map")].some((e) => e.sfGL && e.offsetWidth), null, { timeout: 30000 });
    if (await p.evaluate(() => { const g = document.querySelector("#multi"); return !!g && g.getBoundingClientRect().height > 0 && ![...document.querySelectorAll(".maplibregl-map")].some((e) => e.sfGL && e.offsetWidth); })) { console.log(`ok   ${tag}: opens on its small multiples, no citywide map view`); await p.close(); continue; }
    let last = "", still = 0;
    for (let t = 0; t < 60 && still < 4; t++) {
      await p.waitForTimeout(300);
      const cam = await p.evaluate(() => {
        const e = [...document.querySelectorAll(".maplibregl-map")].filter((x) => x.sfGL && x.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
        return e && e.sfGL.loaded() && !e.sfGL.isMoving() ? JSON.stringify([e.sfGL.getCenter(), e.sfGL.getZoom()]) : "";
      });
      still = cam && cam === last ? still + 1 : 0; last = cam;
    }
    const r = await p.evaluate((SF) => {
      const e = [...document.querySelectorAll(".maplibregl-map")].filter((x) => x.sfGL && x.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
      // a tool that opens on its small multiples (the convenience map's grid) has no citywide map view to measure
      const grid = document.querySelector("#multi");
      if (grid && grid.getBoundingClientRect().height > 0 && getComputedStyle(grid).visibility !== "hidden" && +getComputedStyle(grid).opacity > 0) return { grid: true };
      // the whole map, though a page that scrolls may run it past the foot of the screen
      const m = e.getBoundingClientRect(), vis = { l: m.left, t: m.top, r: m.right, b: m.bottom };
      const a = e.sfGL.project([SF[0][0], SF[1][1]]), b = e.sfGL.project([SF[1][0], SF[0][1]]);
      const box = { l: a.x + m.left, t: a.y + m.top, r: b.x + m.left, b: b.y + m.top };
      // panels down a whole side or across a whole top or foot: positioned boxes over the map with a fill, or with
      // words in them (a title over the map's top)
      const room = { ...vis };
      const filled = (x) => { const c = getComputedStyle(x).backgroundColor; return c && c !== "transparent" && !/,\s*0\)$/.test(c); };
      [...document.querySelectorAll("body *")].forEach((x) => {
        if (e.contains(x) && x.closest(".maplibregl-canvas-container")) return;
        if (x.contains(e) || !/absolute|fixed|sticky/.test(getComputedStyle(x).position) || !(filled(x) || (x.textContent || "").trim().length > 12) || getComputedStyle(x).visibility === "hidden" || x.closest("[hidden]")) return;
        const q = x.getBoundingClientRect();
        if (q.width < 1 || q.height < 1 || q.right <= vis.l || q.left >= vis.r || q.bottom <= vis.t || q.top >= vis.b) return;
        const tall = Math.min(q.bottom, vis.b) - Math.max(q.top, vis.t) >= 0.6 * (vis.b - vis.t), wide = Math.min(q.right, vis.r) - Math.max(q.left, vis.l) >= 0.6 * (vis.r - vis.l);
        if (tall && !wide) { if (q.left - vis.l < vis.r - q.right) room.l = Math.max(room.l, q.right); else room.r = Math.min(room.r, q.left); }
        else if (wide && !tall) { if (q.top - vis.t < vis.b - q.bottom) room.t = Math.max(room.t, q.bottom); else room.b = Math.min(room.b, q.top); }
      });
      return { vis, room, box, zoom: e.sfGL.getZoom() };
    }, SF);
    if (r.grid) { console.log(`ok   ${tag}: opens on its small multiples, no citywide map view`); await p.close(); continue; }
    const rw = r.room.r - r.room.l, rh = r.room.b - r.room.t, bw = r.box.r - r.box.l, bh = r.box.b - r.box.t, fill = Math.max(bw / rw, bh / rh);
    const inside = r.box.l >= r.vis.l - SLACK && r.box.t >= r.vis.t - SLACK && r.box.r <= r.vis.r + SLACK && r.box.b <= r.vis.b + SLACK;
    const ok = fill >= MIN && inside;
    if (!ok) fail++;
    console.log(`${ok ? "ok  " : "FAIL"} ${tag}: city ${Math.round(bw)}x${Math.round(bh)} in room ${Math.round(rw)}x${Math.round(rh)}, ${Math.round(fill * 100)}%${inside ? "" : ", runs off the map"} (zoom ${r.zoom.toFixed(2)})`);
    if (process.env.STORY_SHOTS) await p.screenshot({ path: `${process.env.STORY_SHOTS}/tool-${tool.replace(/\//g, "-")}-${W}x${H}.png` });
  } catch (e) {
    fail++;
    console.log(`FAIL ${tag}: ${e.message.split("\n")[0]}`);
  }
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "every tool opens on the city at 90%");
process.exit(fail ? 1 : 0);
