// 1.4's crowding and wait story steps on one census tract and on the city's tracts (Bryan, 2026-12-15: Bayview tract 234,
// an MTC Equity Priority Community, is the example for both average wait and crowding; and "in both the commute
// standing room and wait time sections, change the overview map to tract-level displays. And use the same good/bad
// scale as the main dashboard that shows SF average").
//
// In Chromium, at a laptop and a phone size, on the crowding map as a story frame (src/muni-crowded-trips.mjs,
// ?story=1&flow):
//   - dest, "tract": "06075023400": the tract's outline and name drawn, its work neighborhoods as bubbles, and the frame
//     fitted to them, filling 90% of the frame (sfMap's story fit);
//   - lines, crowd, the tract: its commuters' flow (tract-06075023400, crowded-commutes.py FOCUS_TRACTS), led by the 29,
//     the frame fitted to the flow and the tract;
//   - areas, crowd and wait, "by": "tract": every tract filled from the Muni dashboard's scale (muni-community.mjs
//     mapScale, so the same fill for tract 234), no bubbles, the key the dashboard's with "SF avg" marked and the
//     missing-data swatch, and tract 234 outlined.
// Before the tract keys, these drew the city's neighborhood bubbles with no tract, flow or outline.
//
// Run: node tests/muni-tract-story-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or STORY_BASE).
// BEFORE_HTML=<file> serves that file as the frame page instead, to show the test failing on older code.

import fs from "node:fs";
import { chromium } from "playwright";
import { tripsData } from "../src/muni-crowded-trips.mjs";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const SIZES = [[1366, 768], [390, 844]];
const ID = "06075023400", KEY = `tract-${ID}`;
const T = tripsData(), at = T.tractMap.shapes.findIndex((s) => s[0] === ID);
const want = { crowd: T.tractMap.crowd.fill[at], wait: T.tractMap.wait.fill[at] };
const STATES = {
  dest: { layer: "dest", tract: ID, box: "top-left" },
  lines: { layer: "lines", metric: "crowd", tract: ID, box: "top-left" },
  crowd: { layer: "areas", group: "commute", measure: "crowd", by: "tract", tract: ID, box: "top-left" },
  wait: { layer: "areas", group: "commute", measure: "wait", by: "tract", tract: ID, box: "top-left" },
};

const browser = await chromium.launch();
let fail = 0;
const report = (tag, bad, what) => { if (bad.length) fail++; console.log(`${bad.length ? "FAIL" : "ok  "} ${tag}: ${what}${bad.length ? " - " + bad.join("; ") : ""}`); };
for (const [W, H] of SIZES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const tag = `${W}x${H}`;
  if (process.env.BEFORE_HTML) await p.route(/\/transportation\/muni\/crowded-trips\/\?story/, (rt) => rt.fulfill({ contentType: "text/html", body: fs.readFileSync(process.env.BEFORE_HTML, "utf8") }));
  try {
    await p.goto(`${BASE}/transportation/muni/crowded-trips/?story=1&flow`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => window.ccSetState && [...document.querySelectorAll(".maplibregl-map")].some((e) => e.sfGL && e.sfGL.loaded()), null, { timeout: 30000 });
    const words = W > 760 ? { top: 72, right: 24, bottom: 30, left: Math.min(454, W - 300) } : { top: 64, right: 12, bottom: 220, left: 12 };
    const padding = W > 760 ? { ...words, right: 280 } : { ...words, top: 70 };
    const set = (st) => p.evaluate(([st, words, padding]) => window.ccSetState(st, { padding, words, duration: 0 }), [st, words, padding]).then(() => p.waitForTimeout(1500));
    const look = () => p.evaluate((ID) => {
      const e = [...document.querySelectorAll(".maplibregl-map")].filter((x) => x.sfGL && x.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], m = e.sfGL;
      const data = (id) => { const s = m.getSource(id); if (!s) return null; return s._data && s._data.geojson ? s._data.geojson : s._data; };
      const outline = ((data("cc-district") || {}).geometry || { coordinates: [] }).coordinates.flat();
      const proj = (pts) => { const q = pts.map((c) => m.project(c)); return q.length ? { l: Math.min(...q.map((v) => v.x)), r: Math.max(...q.map((v) => v.x)), t: Math.min(...q.map((v) => v.y)), b: Math.max(...q.map((v) => v.y)) } : null; };
      const f = e.sfFocus && (e.sfFocus.toArray ? e.sfFocus.toArray() : e.sfFocus);
      const fig = document.querySelector("figure.cct");
      const vis = (id) => !!m.getLayer(id) && m.getLayoutProperty(id, "visibility") !== "none";
      const tracts = vis("cc-tract") ? m.queryRenderedFeatures({ layers: ["cc-tract"] }) : [];
      const mine = tracts.find((x) => x.properties.id === ID);
      return {
        W: e.offsetWidth, H: e.offsetHeight, outline: proj(outline), outlineLL: outline, focus: f ? proj([f[0], f[1], [f[0][0], f[1][1]], [f[1][0], f[0][1]]]) : null,
        name: ((data("cc-dname") || {}).features || []).map((x) => x.properties.name),
        dest: ((data("cc-dest") || {}).features || []).length,
        flow: +(fig.getAttribute("data-flow") || 0), flows: Object.keys(window.__riderFlows || {}),
        tracts: new Set(tracts.map((x) => x.properties.id)).size, mine: mine ? mine.properties.c : null, bubbles: vis("cc"),
        key: document.querySelector(".cct-key").textContent, keyScale: !!document.querySelector(".cct-key .mc-scale"),
        top: ((window.__riderFlows || {})[`tract-${ID}`] || { commute: { lines: [[]] } }).commute.lines[0][0],
      };
    }, ID);
    const fills = (r) => (r.focus ? Math.max((r.focus.r - r.focus.l) / r.W, (r.focus.b - r.focus.t) / r.H) : 0);
    const inside = (r) => r.outline && r.focus && r.outline.l >= r.focus.l - 2 && r.outline.r <= r.focus.r + 2 && r.outline.t >= r.focus.t - 2 && r.outline.b <= r.focus.b + 2;
    // tract 234 lies between Bayshore and the bay, south of Silver Avenue: its outline's middle there
    const where = (r) => { const xs = r.outlineLL.map((c) => c[0]), ys = r.outlineLL.map((c) => c[1]); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2; return xs.length && cx > -122.40 && cx < -122.38 && cy > 37.71 && cy < 37.73; };
    const named = (r) => r.name.some((x) => /^Tract 234\b/.test(x));

    await set(STATES.dest);
    let r = await look(), bad = [];
    if (!where(r)) bad.push("tract 234's outline isn't drawn");
    if (!named(r)) bad.push(`no "Tract 234" label (${r.name})`);
    if (r.dest < 8) bad.push(`${r.dest} work neighborhoods`);
    if (fills(r) < 0.85 || !inside(r)) bad.push(`the fitted region fills ${Math.round(fills(r) * 100)}% of the frame${inside(r) ? "" : ", the tract outside it"}`);
    report(tag, bad, `dest: ${r.dest} work neighborhoods, focus fills ${Math.round(fills(r) * 100)}%`);

    await set(STATES.lines);
    r = await look(); bad = [];
    if (!r.flows.includes(KEY) || r.flow < 20) bad.push(`flow ${r.flow} stretches (${r.flows})`);
    if (r.top !== "29") bad.push(`top line ${r.top}`);
    if (!where(r)) bad.push("tract 234's outline isn't drawn");
    if (fills(r) < 0.85 || !inside(r)) bad.push(`the fitted region fills ${Math.round(fills(r) * 100)}% of the frame${inside(r) ? "" : ", the tract outside it"}`);
    report(tag, bad, `lines: ${r.flow} flow stretches, top line ${r.top}, focus fills ${Math.round(fills(r) * 100)}%`);

    for (const k of ["crowd", "wait"]) {
      await set(STATES[k]);
      r = await look(); bad = [];
      const sf = T.tractMap[k].sf;
      if (r.tracts < 150) bad.push(`${r.tracts} tracts drawn`);
      if (r.bubbles) bad.push("neighborhood bubbles still drawn");
      if (r.mine !== want[k]) bad.push(`tract 234 filled ${r.mine}, the dashboard's ${want[k]}`);
      if (!r.keyScale || !r.key.includes(`SF avg ${String(Math.round(10 * sf) / 10).replace(/\.0$/, "")} min`) || !r.key.includes("Missing data")) bad.push(`key "${r.key}"`);
      if (!where(r)) bad.push("tract 234 isn't outlined");
      report(tag, bad, `${k} by tract: ${r.tracts} tracts, tract 234 ${r.mine}, key "${r.key.slice(0, 60)}"`);
    }
  } catch (e) {
    fail++;
    console.log(`FAIL ${tag}: ${e.message.split("\n")[0]}`);
  }
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "the story focuses on tract 234 and maps the tracts on the dashboard's scale");
process.exit(fail ? 1 : 0);
