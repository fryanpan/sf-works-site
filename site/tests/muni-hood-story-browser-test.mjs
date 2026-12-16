// A crowding-map story step can name a neighborhood instead of a supervisor district (Bryan, 2026-12-15, picking the
// Outer Richmond, the worst for crowding, as 1.4's crowding example): "hood": "Outer Richmond" focuses the map on that
// Analysis Neighborhood.
//
// In Chromium, at a laptop and a phone size: open the crowding map as a story frame (src/muni-crowded-trips.mjs,
// ?story=1&flow) and set three states the way the story does.
//   - dest: the Outer Richmond's work neighborhoods as bubbles (the Financial District the biggest), its outline drawn,
//     its name on the map, and the frame fitted to it and its destinations, filling 90% of the frame (sfMap's story fit);
//   - lines, crowd: its commuters' flow (hood-outer-richmond, muni-rider-flows.json areas.hood["Outer Richmond"].commute),
//     led by the 38R, with the frame fitted to the flow and its outline;
//   - lines with callout "riders" and compare "5R": two "riders pass through here" labels.
// Before the "hood" key, each of these drew the citywide map with no destinations, no flow and no outline.
//
// Run: node tests/muni-hood-story-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or STORY_BASE).

import fs from "node:fs";
import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const SIZES = [[1366, 768], [390, 844]];
const HOOD = "Outer Richmond", KEY = "hood-outer-richmond";
const DEST = { layer: "dest", hood: HOOD, box: "top-left" };
const LINES = { layer: "lines", metric: "crowd", hood: HOOD, box: "top-left" };
const CALLOUT = { ...LINES, callout: "riders", compare: "5R" };

const browser = await chromium.launch();
let fail = 0;
const report = (tag, bad, what) => { if (bad.length) fail++; console.log(`${bad.length ? "FAIL" : "ok  "} ${tag}: ${what}${bad.length ? " - " + bad.join("; ") : ""}`); };
for (const [W, H] of SIZES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  const tag = `${W}x${H}`;
  // BEFORE_HTML: serve this file as the frame page instead (a render of the page without the "hood" key), so the test
  // can be shown failing on the code it guards
  if (process.env.BEFORE_HTML) await p.route(/\/transportation\/muni\/crowded-trips\/\?story/, (rt) => rt.fulfill({ contentType: "text/html", body: fs.readFileSync(process.env.BEFORE_HTML, "utf8") }));
  try {
    await p.goto(`${BASE}/transportation/muni/crowded-trips/?story=1&flow`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => window.ccSetState && [...document.querySelectorAll(".maplibregl-map")].some((e) => e.sfGL && e.sfGL.loaded()), null, { timeout: 30000 });
    const words = W > 760 ? { top: 72, right: 24, bottom: 30, left: Math.min(454, W - 300) } : { top: 64, right: 12, bottom: 220, left: 12 };
    const padding = W > 760 ? { ...words, right: 280 } : { ...words, top: 70 };
    const set = (st) => p.evaluate(([st, words, padding]) => window.ccSetState(st, { padding, words, duration: 0 }), [st, words, padding]).then(() => p.waitForTimeout(1200));
    // what the map shows: the outline drawn, its name, the dest bubbles, the flow, the callouts, and how much of the frame
    // the fitted region (the element's sfFocus) and the outline take
    const look = () => p.evaluate(() => {
      const e = [...document.querySelectorAll(".maplibregl-map")].filter((x) => x.sfGL && x.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], m = e.sfGL;
      const data = (id) => { const s = m.getSource(id), d = s._data && s._data.geojson ? s._data.geojson : s._data; return d; };
      const outline = (data("cc-district").geometry.coordinates || []).flat();
      const proj = (pts) => { const q = pts.map((c) => m.project(c)); return q.length ? { l: Math.min(...q.map((v) => v.x)), r: Math.max(...q.map((v) => v.x)), t: Math.min(...q.map((v) => v.y)), b: Math.max(...q.map((v) => v.y)) } : null; };
      const f = e.sfFocus && (e.sfFocus.toArray ? e.sfFocus.toArray() : e.sfFocus);
      const fig = document.querySelector("figure.cct");
      return {
        W: e.offsetWidth, H: e.offsetHeight, outlineN: outline.length, outline: proj(outline), focus: f ? proj([f[0], f[1], [f[0][0], f[1][1]], [f[1][0], f[0][1]]]) : null,
        name: (data("cc-dname").features || []).map((x) => x.properties.name),
        dest: (data("cc-dest").features || []).map((x) => [x.properties.name, x.properties.n]).sort((a, b) => b[1] - a[1]),
        flow: +(fig.getAttribute("data-flow") || 0), flowKey: Object.keys(window.__riderFlows || {}),
        callouts: [...document.querySelectorAll(".cct-callout")].map((x) => [x.getAttribute("data-k"), x.textContent]),
        key: document.querySelector(".cct-key").textContent,
      };
    });
    const fills = (r) => (r.focus ? Math.max((r.focus.r - r.focus.l) / r.W, (r.focus.b - r.focus.t) / r.H) : 0);
    const inside = (r) => r.outline && r.focus && r.outline.l >= r.focus.l - 2 && r.outline.r <= r.focus.r + 2 && r.outline.t >= r.focus.t - 2 && r.outline.b <= r.focus.b + 2;

    await set(DEST);
    let r = await look(), bad = [];
    if (!r.outlineN) bad.push("no outline");
    if (!r.name.includes(HOOD)) bad.push(`no name label (${r.name})`);
    if (r.dest.length < 10 || r.dest[0][0] !== "Financial District/South Beach") bad.push(`destinations ${JSON.stringify(r.dest.slice(0, 3))}`);
    if (fills(r) < 0.85 || !inside(r)) bad.push(`the fitted region fills ${Math.round(fills(r) * 100)}% of the frame${inside(r) ? "" : ", the neighborhood outside it"}`);
    if (!r.key.includes(HOOD)) bad.push(`key "${r.key}"`);
    report(tag, bad, `dest: ${r.dest.length} work neighborhoods, top ${r.dest[0] && r.dest[0].join(" ")}, focus fills ${Math.round(fills(r) * 100)}%`);

    await set(LINES);
    r = await look(); bad = [];
    if (!r.flowKey.includes(KEY)) bad.push(`flow not loaded (${r.flowKey})`);
    if (r.flow < 50) bad.push(`${r.flow} flow stretches`);
    if (!r.outlineN) bad.push("no outline");
    if (fills(r) < 0.85 || !inside(r)) bad.push(`the fitted region fills ${Math.round(fills(r) * 100)}% of the frame${inside(r) ? "" : ", the neighborhood outside it"}`);
    const lines = await p.evaluate((k) => ((window.__riderFlows || {})[k] || { commute: { lines: [] } }).commute.lines.map((x) => x[0]), KEY);
    if (lines[0] !== "38R") bad.push(`top line ${lines[0]}`);
    report(tag, bad, `lines: ${r.flow} flow stretches, lines ${lines.slice(0, 4).join(", ")}, focus fills ${Math.round(fills(r) * 100)}%`);

    await set(CALLOUT);
    r = await look(); bad = [];
    const ks = r.callouts.map((c) => c[0]);
    if (!ks.includes("riders") || !ks.includes("compare") || !r.callouts.every((c) => /\d riders pass through here/.test(c[1]))) bad.push(`callouts ${JSON.stringify(r.callouts)}`);
    report(tag, bad, `callouts: ${r.callouts.map((c) => c[1]).join(" | ")}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${tag}: ${e.message.split("\n")[0]}`);
  }
  await p.close();
}
await browser.close();
console.log(fail ? `${fail} failed` : "a neighborhood step draws and frames its neighborhood");
process.exit(fail ? 1 : 0);
