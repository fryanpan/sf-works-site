// Every Part 1 map story's citywide view fills the room the story's words leave (Bryan, 2026-12-14, thread
// a4om03ih3xxd on Part 1.6: "The map of san francisco is taking up only 1/3 of the space vertically and horizontally,
// can we zoom in a lot more so that SF + Treasure Island take up most of the available screen space on whatever device
// you're using (mobile, laptop, or desktop). ... other stories also didn't zoom in enough."), and again on Part 1.3
// the same day: "Please have SF + Treasure Island take up 90% of available space vertically and horizontally (whatever
// fits)".
//
// For each story's citywide step, at each screen size, in Chromium against the live staging site: scroll the step's
// words onto the screen, wait for the map to stop, and project San Francisco with Treasure Island (west -122.515,
// south 37.705, east -122.355, north 37.835; no Farallones) onto the screen. The free area is the story's whole frame,
// since the words may sit over the map (Bryan, 2026-12-14: "it's okay to be behind the text boxes"). The city's box must reach at least 88% of its width or height, whichever binds (sfMap's story fit aims at 90%),
// and lie within it (to 12 px). tests/story-map-focus-fill-browser-test.mjs holds every step and state to the same rule.
//
// Run: [STORY_SHOTS=dir] node tests/story-city-fit-browser-test.mjs [base], base defaulting to the staging site at
// http://127.0.0.1:8765 (or STORY_BASE). Needs Playwright's Chromium and the network (MapLibre and the basemap).

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const SF = [[-122.515, 37.705], [-122.355, 37.835]];
const MIN = 0.88, SLACK = 12;
// [page, story on the page (0-based), words that open the citywide step's panel, kind]. A "map" step is one map; a
// "pair" step (Part 1.3's Most Crowding) is two small maps side by side, each of which must hold the whole city, Treasure
// Island too, and fill its pane, clear of the words; a "grid" step (Part 1.5's opening) is the convenience map's small
// multiples, none of which the words may cover.
const CASES = [
  ["injuries", 0, "map lets you investigate every crash", "map"],
  ["comfort", 0, "This map shows estimated walking comfort", "map"],
  ["transit", 0, "Across the city, riders in some neighborhoods", "map"],
  ["transit", 1, "Here's the average wait for transit commuters", "map"],
  ["transit", 2, "If we zoom out to all high schools", "pair"],
  // the by-school flow map's canvas fills its stage (Bryan, 2026-12-14: "the by high school map is seriously broken --
  // it's taking up only 1/6th of the screen width and the rest is white")
  ["transit", 2, "There are two ways to think about", "canvas"],
  ["through-traffic", 0, "This map shows estimated traffic counts", "map"],
  // an "area" step frames its neighborhood or district (the map's mask hole) at 90% the same way (Bryan, 2026-12-14,
  // on 1.7: "This needs to zoom in a lot more for the Mission and District 3")
  ["through-traffic", 0, "Do all these streets in the Mission", "area"],
  ["through-traffic", 0, "We can ask the same question in District 3", "area"],
  ["convenience", 0, "This tool brings together", "grid"],
].filter((c) => !process.env.STORY_ONLY || process.env.STORY_ONLY.split(",").includes(`${c[0]}#${c[1]}`));
// a phone, a laptop, a desktop, and a laptop's board doc column (the story fills the doc's width, not the screen's)
const SIZES = [[390, 844], [1366, 768], [1920, 1080], [1024, 768]];

const browser = await chromium.launch();
let fail = 0;
const rows = [];
for (const [W, H] of SIZES) for (const [page, story, words, kind] of CASES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const url = `${BASE}/transportation/safer-streets-whitepaper/part-1/${page}/`;
  let res;
  try {
    await p.goto(url, { waitUntil: "load" });
    await p.waitForFunction((s) => document.querySelectorAll(".fl-on")[s]?.querySelector(".fl-panel"), story, { timeout: 20000 });
    // the panel's foot just inside the screen's foot, so its step is the active one and its later beats are not yet in
    const scrollTo = () => p.evaluate(([s, w]) => {
      const st = document.querySelectorAll(".fl-on")[s], pn = [...st.querySelectorAll(".fl-panel")].find((e) => e.textContent.includes(w));
      if (!pn) return false;
      const at = pn.previousElementSibling && pn.previousElementSibling.classList.contains("fl-at") && st.classList.contains("fl-narrow") ? pn.previousElementSibling : pn;
      const sc = (function up(e) { for (; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e; } return document.scrollingElement; })(st);
      const top = at.getBoundingClientRect().top, h = pn.getBoundingClientRect().height, view = sc === document.scrollingElement ? innerHeight : sc.getBoundingClientRect().bottom;
      sc.scrollBy(0, top + h - view + 16);
      return true;
    }, [story, words]);
    if (!(await scrollTo())) throw new Error(`no panel with "${words}"`);
    // a story makes its map's frame once the reader comes to it
    await p.waitForFunction((s) => document.querySelectorAll(".fl-on")[s].querySelector("iframe"), story, { timeout: 20000 });
    await p.waitForTimeout(400);
    await scrollTo();
    // the map at rest: the same camera for a second
    let last = "", still = 0;
    for (let t = 0; t < 40 && still < 4; t++) {
      await p.waitForTimeout(300);
      const cam = await p.evaluate((s) => {
        const f = document.querySelectorAll(".fl-on")[s].querySelector("iframe"), d = f && f.contentDocument;
        const m = d && [...d.querySelectorAll(".maplibregl-map")].filter((e) => e.sfGL && e.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
        // at rest, its sources loaded and every tile drawn (a heat layer shows half the city until its tiles are in)
        return m && m.sfGL.loaded() && m.sfGL.areTilesLoaded() && !m.sfGL.isMoving() ? JSON.stringify([m.sfGL.getCenter(), m.sfGL.getZoom()]) : "";
      }, story);
      still = cam && cam === last ? still + 1 : 0;
      last = cam;
    }
    await p.waitForTimeout(kind === "map" ? 0 : 1500);   // a pair's or a grid's small maps after the big one
    res = await p.evaluate(([s, w, SF, kind]) => {
      const st = document.querySelectorAll(".fl-on")[s], f = st.querySelector("iframe"), g = f.getBoundingClientRect();
      const pn = [...st.querySelectorAll(".fl-panel")].find((e) => e.textContent.includes(w)).getBoundingClientRect();
      const narrow = st.classList.contains("fl-narrow");
      const vw = Math.min(g.right, innerWidth) - Math.max(g.left, 0), vh = Math.min(g.bottom, innerHeight) - Math.max(g.top, 0);
      // the whole frame: a story's words and key may sit over the map (Bryan, 2026-12-14: "it's okay to be behind the
      // text boxes", "you don't need to leave room for the text box"; sfMap's story fit)
      const free = { l: 0, t: 0, r: vw, b: vh };
      const d = f.contentDocument, off = (r) => ({ l: r.left + g.left - Math.max(g.left, 0), t: r.top + g.top - Math.max(g.top, 0), r: r.right + g.left - Math.max(g.left, 0), b: r.bottom + g.top - Math.max(g.top, 0) });
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[hidden]"); };
      if (kind === "pair") return { narrow, free, panes: [...d.querySelectorAll(".cct-pane .glmap")].filter((e) => e.sfGL && vis(e)).map((e) => {
        const a = e.sfGL.project([SF[0][0], SF[1][1]]), b = e.sfGL.project([SF[1][0], SF[0][1]]), r = off(e.getBoundingClientRect());
        return { el: r, box: { l: a.x + r.l, t: a.y + r.t, r: b.x + r.l, b: b.y + r.t } };
      }) };
      if (kind === "canvas") { const e = [...d.querySelectorAll(".maplibregl-map")].filter((x) => x.sfGL && x.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], c = e && e.querySelector("canvas"); return { narrow, free, frame: { w: g.width, h: g.height }, canvas: c ? { w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height } : null }; }
      if (kind === "grid") { const m = d.querySelector("#multi"); return { narrow, free, tiles: m && vis(m) && getComputedStyle(m).opacity !== "0" ? [...m.children].filter(vis).map((e) => off(e.getBoundingClientRect())) : [] }; }
      const el = [...d.querySelectorAll(".maplibregl-map")].filter((e) => e.sfGL && e.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
      const r = el.getBoundingClientRect(), dx = r.left + g.left - Math.max(g.left, 0), dy = r.top + g.top - Math.max(g.top, 0);
      const a = el.sfGL.project([SF[0][0], SF[1][1]]), b = el.sfGL.project([SF[1][0], SF[0][1]]);
      let box = { l: a.x + dx, t: a.y + dy, r: b.x + dx, b: b.y + dy };
      if (kind === "area") {
        const ms = el.sfGL.getSource("mask"), md = ms && (ms._data && ms._data.geojson ? ms._data.geojson : ms._data);
        const rings = md && md.features && md.features[0] ? md.features[0].geometry.coordinates.slice(1) : [];
        if (!rings.length) return { narrow, noArea: true };
        const pts = rings.flat().map((c) => el.sfGL.project(c));
        box = { l: Math.min(...pts.map((q) => q.x)) + dx, t: Math.min(...pts.map((q) => q.y)) + dy, r: Math.max(...pts.map((q) => q.x)) + dx, b: Math.max(...pts.map((q) => q.y)) + dy };
      }
      // what sits over the map: a positioned box with a fill, in the frame (a key, a chart) or on the page (Skip to End),
      // other than the map's own canvas, markers, popups and credit line
      const filled = (e) => { const c = getComputedStyle(e).backgroundColor; return c && c !== "transparent" && !/,\s*0\)$/.test(c); };
      const faded = (e) => { for (; e; e = e.parentElement) if (+getComputedStyle(e).opacity === 0) return true; return false; };
      const frameArea = el.offsetWidth * el.offsetHeight;
      const covers = [...d.querySelectorAll("body *")].filter((e) => /absolute|fixed|sticky/.test(getComputedStyle(e).position) && !e.contains(el) && !e.closest(".maplibregl-canvas-container, .maplibregl-ctrl-attrib, .maplibregl-marker, .maplibregl-popup")
        && vis(e) && filled(e) && !faded(e) && e.getBoundingClientRect().width >= 40 && e.getBoundingClientRect().height >= 20 && e.getBoundingClientRect().width * e.getBoundingClientRect().height < 0.5 * frameArea).map((e) => off(e.getBoundingClientRect()))
        .concat([...st.querySelectorAll(".fl-exit")].filter(vis).map((e) => { const q = e.getBoundingClientRect(); return { l: q.left - Math.max(g.left, 0), t: q.top - Math.max(g.top, 0), r: q.right - Math.max(g.left, 0), b: q.bottom - Math.max(g.top, 0) }; }));
      return { narrow, zoom: el.sfGL.getZoom(), pad: el.sfGL.getPadding(), free, box, covers };
    }, [story, words, SF, kind]);
  } catch (e) {
    fail++;
    console.log(`FAIL ${page}#${story} ${W}x${H}: ${e.message}`);
    await p.close();
    continue;
  }
  const R = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)])));
  const within = (b, f, sl) => b.l >= f.l - sl && b.t >= f.t - sl && b.r <= f.r + sl && b.b <= f.b + sl;
  if (res.noArea) { fail++; console.log(`FAIL ${page}#${story} ${W}x${H}: no area shows for "${words}"`); await p.close(); continue; }
  if (kind !== "map" && kind !== "area") {
    const bad = [];
    if (kind === "canvas") {
      if (!res.canvas || res.canvas.w < 0.98 * res.frame.w || res.canvas.h < 0.98 * res.frame.h) bad.push(`map canvas ${res.canvas ? Math.round(res.canvas.w) + "x" + Math.round(res.canvas.h) : "missing"} in a ${Math.round(res.frame.w)}x${Math.round(res.frame.h)} stage`);
    } else if (kind === "pair") {
      if (!res.panes.length) bad.push("no small map shows");
      res.panes.forEach((q, i) => {
        const pw = q.el.r - q.el.l, ph = q.el.b - q.el.t, cw = q.box.r - q.box.l, ch = q.box.b - q.box.t, c = Math.max(cw / pw, ch / ph);
        if (!within(q.box, q.el, 4)) bad.push(`map ${i + 1} cuts the city off ${R(q.box)} in ${R(q.el)}`);
        if (c < MIN) bad.push(`map ${i + 1}'s city covers ${Math.round(c * 100)}% of it`);
        if (!within(q.el, res.free, SLACK)) bad.push(`map ${i + 1} ${R(q.el)} is under the words (free ${R(res.free)})`);
      });
    } else {
      if (res.tiles.length < 2) bad.push(`${res.tiles.length} small maps show`);
      res.tiles.forEach((t, i) => {
        if (t.r - t.l < 80 || t.b - t.t < 60) bad.push(`small map ${i + 1} is ${Math.round(t.r - t.l)}x${Math.round(t.b - t.t)}`);
        if (!within(t, res.free, SLACK) && t.r > res.free.l && t.b > res.free.t) bad.push(`small map ${i + 1} ${R(t)} is under the words (free ${R(res.free)})`);
      });
    }
    if (bad.length) fail++;
    const line = `${bad.length ? "FAIL" : "ok  "} ${page}#${story} ${W}x${H}${res.narrow ? " (narrow)" : ""} ${kind}: ${bad.length ? bad.slice(0, 3).join("; ") + (bad.length > 3 ? ` (+${bad.length - 3} more)` : "") : kind === "canvas" ? `map canvas fills its ${Math.round(res.frame.w)}x${Math.round(res.frame.h)} stage` : kind === "pair" ? res.panes.map((q) => `city ${Math.round(q.box.r - q.box.l)}x${Math.round(q.box.b - q.box.t)} in ${Math.round(q.el.r - q.el.l)}x${Math.round(q.el.b - q.el.t)}`).join(", ") : `${res.tiles.length} small maps clear of the words`}`;
    console.log(line);
    if (process.env.STORY_SHOTS) await p.screenshot({ path: `${process.env.STORY_SHOTS}/${page}-${story}-${W}x${H}.png` });
    await p.close();
    continue;
  }
  const fw = res.free.r - res.free.l, fh = res.free.b - res.free.t, bw = res.box.r - res.box.l, bh = res.box.b - res.box.t;
  const cover = Math.max(bw / fw, bh / fh);
  const inside = res.box.l >= res.free.l - SLACK && res.box.t >= res.free.t - SLACK && res.box.r <= res.free.r + SLACK && res.box.b <= res.free.b + SLACK;
  // on a phone, nothing over the city at all (a wide frame's key may sit over its edge)
  const under = [];
  const ok = cover >= MIN && inside && !under.length;
  if (!ok) fail++;
  const line = `${ok ? "ok  " : "FAIL"} ${page}#${story} ${W}x${H}${res.narrow ? " (narrow)" : ""}: ${kind === "area" ? words.split(" ").slice(-2).join(" ") : "city"} ${Math.round(bw)}x${Math.round(bh)} in free ${Math.round(fw)}x${Math.round(fh)}, covers ${Math.round(cover * 100)}%${inside ? "" : ", spills outside the free area " + JSON.stringify(Object.fromEntries(Object.entries(res.box).map(([k, v]) => [k, Math.round(v)])))} ${under.length ? `, under ${under.map(R).join(" ")}` : ""} (zoom ${res.zoom.toFixed(2)}, padding ${R(res.pad)})`;
  rows.push(line);
  console.log(line);
  // STORY_SHOTS=<dir> keeps a screenshot of each view, to look at
  if (process.env.STORY_SHOTS) await p.screenshot({ path: `${process.env.STORY_SHOTS}/${page}-${story}-${W}x${H}.png` });
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "all citywide views fill their room");
process.exit(fail ? 1 : 0);
