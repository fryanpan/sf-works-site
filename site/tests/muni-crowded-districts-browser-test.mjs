#!/usr/bin/env node
// Bryan, 2026-12-14, on Part 1.4's "Crowding by Community" step ("this bubble chart is unreadable ... there's just, like,
// minutes all over the place") and "Average Wait Time by Community" ("the bubble diagram for the wait times is also
// equally bad"): "You can also do it by district", then "make sure that the numbers are inside each bubble".
//
// Both steps' map states ask for the areas layer by district ("by": "district"). In the story frame, at 1366 and 390
// wide, each step draws 11 bubbles, one per supervisor district, and 11 labels; each label's box (measured with the
// browser's own text metrics) lies inside its own bubble, inside the screen, clear of every other bubble and label;
// each figure's ink beats 4.5:1 against its bubble. The figures are the district rows of muni-crowded-commutes.json,
// read the way the neighborhoods' are (tripRow): standing-room minutes min[0], average wait min[5].
//
//   node tests/muni-crowded-districts-browser-test.mjs [--shots <dir>] [--mdx <transit.mdx to read the steps from>]
//
// Needs Chrome (system Chrome if present, else Playwright's Chromium) and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { tripRow } from "../src/muni-riders.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };

// the two steps' map states, straight from the story
const MDX = process.argv.includes("--mdx") ? process.argv[process.argv.indexOf("--mdx") + 1] : path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx");
const mdx = fs.readFileSync(MDX, "utf8");
// School Trips' "Crowding by Home Community" step opens on the districts and zooms back out to them at its [3] (Bryan,
// 2026-12-14, step text: "Highlight D9 and add a label for 'District 9'", "Zoom out to a map showing a bubble for each
// district"; by voice: "the bubbles in Story 3 are also totally messed up"): both states, high schoolers' rows, D9 outlined,
// its own bubble ringed dark and carrying the name ("D9"), and no "District 9" printed over the bubbles. At 390 the
// bubbles shrink with the map until none touches another (a phone's D9 sat on D8 and D10).
const schoolStates = () => {
  const i = mdx.indexOf("**School Trips: Crowding by Home Community**"), j = mdx.lastIndexOf("<MapStep state={", i);
  if (i < 0 || j < 0) return [];
  const head = mdx.slice(j, i), st = JSON.parse(/<MapStep state=\{(\{.*?\})\}(?: states=|>)/.exec(head)[1]);
  const more = /states=\{(\{.*\})\}>/s.exec(head), states = more ? JSON.parse(more[1]) : {};
  return [["School Trips: Crowding by Home Community [1]", st], ...Object.keys(states).filter((k) => states[k].layer === "areas").map((k) => [`School Trips: Crowding by Home Community [${k}]`, states[k]])];
};
// the commuters' two community steps, found by their map states rather than their words, which Bryan rewrites: the first
// areas step on standing-room minutes and the first on average wait, neither framing an SFMTA slide
const allStates = [...mdx.matchAll(/<MapStep state=\{(\{.*?\})\}(?: states=|>)/g)].map((m) => JSON.parse(m[1])).map((st) => (st.scene === "map" ? st.map : st));
const firstAreas = (measure) => allStates.find((st) => st.layer === "areas" && st.measure === measure && (st.group || "commute") === "commute" && !st.slide) || null;
const STEPS = [[firstAreas("crowd"), "crowd", "commute"], [firstAreas("wait"), "wait", "commute"],
  ...schoolStates().map(([h, st]) => [st, "crowd", "school", h])];
const D = JSON.parse(fs.readFileSync(path.join(SITE, "data/muni-crowded-commutes.json"), "utf8"));
const COL = { crowd: 2, wait: 3 };

const ct = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const files = new Map([[ct.path + "/", ct.render()]]);
for (const f of typeof ct.pages === "function" ? ct.pages() : []) files.set(f.path, f.html);
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, body = files.get(u);
  if (body == null) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": u.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
const SYS = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch(fs.existsSync(SYS) ? { executablePath: SYS } : {});

try {
  check(STEPS.some((x) => x[2] === "school"), `the School Trips "Crowding by Home Community" step has districts states (${STEPS.filter((x) => x[2] === "school").map((x) => x[3])})`);
  for (const [words, measure, group, name] of STEPS) {
    const st = words, heading = name || (measure === "crowd" ? "Crowding by Community" : "Average Wait Time by Community");
    check(st && st.layer === "areas" && st.measure === measure && st.by === "district", `"${heading}" asks for the ${measure} areas by district (${JSON.stringify(st)})`);
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const tag = `${heading} @${w}`;
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errors = []; page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(base + ct.path + "/?story=1&flow");
      await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
      // as the story sends it: a wide page's words box at the top left, a phone's none
      await page.evaluate(([s, wide]) => window.postMessage({ type: "sfworks:cc-state", state: s, duration: 0,
        pad: wide ? { top: 20, right: 20, bottom: 20, left: 440 } : { top: 12, right: 12, bottom: 12, left: 12 },
        cover: wide ? { top: 20, left: 20, right: 420, bottom: 220 } : null }, "*"), [st || {}, w > 500]);
      await page.waitForTimeout(4000);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, cv = map.getCanvas(), W = cv.clientWidth, H = cv.clientHeight;
        const ctx = document.createElement("canvas").getContext("2d");
        const lum = (hex) => { const c = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
        const bubbles = map.queryRenderedFeatures({ layers: ["cc"] }).map((f) => ({ ...f.properties, at: map.project(f.geometry.coordinates) }));
        const labels = map.queryRenderedFeatures({ layers: ["cc-label"] }).map((f) => f.properties.dn);
        const boxes = bubbles.map((b) => {
          ctx.font = `bold ${b.ts}px "Noto Sans", sans-serif`;
          // 10% over the browser's own width for the map's glyphs; two lines at 1.15 line height
          const tw = 1.1 * Math.max(0.85 * ctx.measureText(b.dn).width, ctx.measureText(b.label).width), th = 2 * 1.15 * b.ts;
          return { b, x0: b.at.x - tw / 2, x1: b.at.x + tw / 2, y0: b.at.y - th / 2, y1: b.at.y + th / 2 };
        });
        const dn = map.queryRenderedFeatures({ layers: ["cc-dname"] }).map((f) => f.properties.name);
        const src = map.getSource("cc-dname"), dl = src.serialize ? src.serialize().data : src._data, dc = dl && dl.features && dl.features[0] ? map.project(dl.features[0].geometry.coordinates) : null;
        const outline = map.querySourceFeatures ? map.querySourceFeatures("cc-district").length : 0;
        const stroke = (b) => map.getPaintProperty("cc", "circle-stroke-color"), ringOf = (b) => {
          const sc = stroke(), sw = map.getPaintProperty("cc", "circle-stroke-width");
          const ev = (e) => Array.isArray(e) && e[0] === "case" ? (b.hi === e[1][2] ? e[2] : e[3]) : e;
          return [ev(sc), ev(sw)];
        };
        return { W, H, labels, dn, dc, outline, n: bubbles.length, bubbles: bubbles.map((b) => ({ dn: b.dn, label: b.label, v: b.v, few: b.few, r: b.r, x: b.at.x, y: b.at.y, fill: b.fill, ink: b.ink, ring: ringOf(b),
          contrast: (Math.max(lum(b.fill), lum(b.ink)) + 0.05) / (Math.min(lum(b.fill), lum(b.ink)) + 0.05) })), boxes: boxes.map((x) => [x.b.dn, x.x0, x.x1, x.y0, x.y1]) };
      });
      check(r.n === 11 && new Set(r.bubbles.map((b) => b.dn)).size === 11, `${tag}: 11 district bubbles (${r.n}: ${r.bubbles.map((b) => b.dn).join(" ")})`);
      check(r.labels.length === 11, `${tag}: 11 labels drawn (${r.labels.join(" ")})`);
      if (r.n !== 11) { await page.close(); continue; }
      const corners = (x) => [[x[1], x[3]], [x[2], x[3]], [x[1], x[4]], [x[2], x[4]]];
      const inCircle = (p, b) => Math.hypot(p[0] - b.x, p[1] - b.y) <= b.r;
      const hitsCircle = (x, b) => Math.hypot(Math.max(x[1], Math.min(b.x, x[2])) - b.x, Math.max(x[3], Math.min(b.y, x[4])) - b.y) < b.r;
      for (const x of r.boxes) {
        const own = r.bubbles.find((b) => b.dn === x[0]);
        check(corners(x).every((p) => inCircle(p, own)), `${tag}: ${x[0]}'s label "${own.label || x[0]}" lies inside its own bubble (r ${own.r})`);
        check(x[1] >= 0 && x[2] <= r.W && x[3] >= 0 && x[4] <= r.H && own.x - own.r >= 0 && own.x + own.r <= r.W && own.y + own.r <= r.H, `${tag}: ${x[0]}'s bubble and label are on screen`);
        const other = r.bubbles.filter((b) => b.dn !== x[0] && hitsCircle(x, b)).map((b) => b.dn);
        check(!other.length, `${tag}: ${x[0]}'s label clear of other bubbles (${other.join(" ")})`);
        const meet = r.boxes.filter((y) => y[0] !== x[0] && y[1] < x[2] && x[1] < y[2] && y[3] < x[4] && x[3] < y[4]).map((y) => y[0]);
        check(!meet.length, `${tag}: ${x[0]}'s label clear of other labels (${meet.join(" ")})`);
      }
      // no two bubbles touch, strokes included (the ringed one's 3px)
      for (let i = 0; i < r.bubbles.length; i++) for (let j = i + 1; j < r.bubbles.length; j++) {
        const a = r.bubbles[i], b = r.bubbles[j], gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r - a.ring[1] - b.ring[1];
        check(gap >= 0, `${tag}: ${a.dn} and ${b.dn} bubbles don't overlap (gap ${gap.toFixed(1)}px)`);
      }
      for (const b of r.bubbles) {
        check(b.contrast >= 4.5, `${tag}: ${b.dn} ink ${b.ink} on ${b.fill} at ${b.contrast.toFixed(1)}:1`);
        const d = D.districts.find((x) => `D${x.id}` === b.dn), v = tripRow(d, group)[COL[measure]];
        if (!b.few) check(b.label === `${Math.round(v)} min` && Math.abs(b.v - v) < 1e-9, `${tag}: ${b.dn} prints "${b.label}" from the data's ${v}`);
      }
      if (st && st.district != null) {
        const name = `District ${st.district}`;
        check(r.outline > 0, `${tag}: ${name} outlined (outline ${r.outline})`);
        // by district the bubble's own "D9" carries the name: none printed at the district's middle, over the bubbles
        check(!r.dn.length, `${tag}: no "${name}" printed over the bubbles (${r.dn.join(", ")})`);
        const own = r.bubbles.find((b) => b.dn === `D${st.district}`), rest = r.bubbles.filter((b) => b !== own);
        check(own && own.ring[0] === "#15181c" && own.ring[1] >= 2.5, `${tag}: D${st.district}'s bubble ringed dark (${own && own.ring})`);
        check(rest.every((b) => b.ring[0] === "#ffffff"), `${tag}: only D${st.district} ringed`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `districts-${measure}-${group}-${String(heading).replace(/\W+/g, "-")}-${w}.png`) });
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      await page.close();
    }
  }
  // the neighborhoods' view, every other areas step, keeps a bubble per neighborhood
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(base + ct.path + "/?story=1&flow");
  await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
  await page.evaluate(() => window.ccSetState({ layer: "areas", measure: "crowd" }));
  await page.waitForTimeout(3000);
  const nh = await page.evaluate(() => document.querySelector(".cct-map").sfGL.queryRenderedFeatures({ layers: ["cc"] }).filter((f) => !f.properties.dn).length);
  check(nh > 11, `without "by", the areas layer keeps a bubble per neighborhood (${nh})`);
  await page.close();
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nmuni-crowded-districts-browser-test: all passed");
