#!/usr/bin/env node
// Bryan, 2026-12-14, on Part 1.4's School Trips story ("Story 3"), asking for school labels and "a bubble for each high
// school" on its own:
//
//   - The flow steps that ring high schools (Key Routes [1] and [2], Lincoln High; Crowding by Home Community [2], the seven
//     schools District 9's high schoolers ride to) name every school, and at 1366 and 390 wide each name lies fully on
//     screen, clear of every other school's name and ring and of the key. At 390 "O'Connell High" sat on "Mission High" and
//     ran off the right edge. Each name's box is worked out here from what the map drew (its anchor and radial offset)
//     and the browser's own text metrics, not from the page's placement code.
//   - Key Routes [3] asks the pair layer for its "By high school" map alone ("pane": "school"): that pane shows, full width,
//     with its bubbles drawn, and the "By home district" pane is hidden. Without "pane" both show.
//
//   node tests/muni-crowded-school-labels-browser-test.mjs [--shots <dir>] [--mdx <transit.mdx to read the steps from>]
//
// Needs Chrome (system Chrome if present, else Playwright's Chromium) and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };

const MDX = process.argv.includes("--mdx") ? process.argv[process.argv.indexOf("--mdx") + 1] : path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx");
const mdx = fs.readFileSync(MDX, "utf8");
// a step's states, by its card's bold heading: [1] the MapStep's state, then each of its numbered states
const statesOf = (heading) => {
  const i = mdx.indexOf(`**${heading}**`), j = mdx.lastIndexOf("<MapStep state={", i);
  if (i < 0 || j < 0) return {};
  const head = mdx.slice(j, i), st = JSON.parse(/<MapStep state=\{(\{.*?\})\}(?: states=|>)/.exec(head)[1]);
  const more = /states=\{(\{.*\})\}>/s.exec(head);
  return { 1: st, ...(more ? JSON.parse(more[1]) : {}) };
};
const keyRoutes = statesOf("School Trips: Crowding on Key Routes"), home = statesOf("School Trips: Crowding by Home Community");
const FLOWS = [...Object.entries(keyRoutes), ...Object.entries(home)].map(([k, st], n) => [n < Object.keys(keyRoutes).length ? `Key Routes [${k}]` : `Home Community [${k}]`, st])
  .filter(([, st]) => st.layer === "flow" && (st.school || (st.schools && st.schools.length)));
check(FLOWS.some(([, st]) => st.schools && st.schools.length >= 7), `a flow step rings District 9's seven schools (${FLOWS.map((f) => f[0])})`);
check(keyRoutes[3] && keyRoutes[3].layer === "pair" && keyRoutes[3].pane === "school", `Key Routes [3] asks for the "By high school" map alone (${JSON.stringify(keyRoutes[3])})`);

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

// the story's frame, sent a state as the story sends it: a wide page's words box at the top left, a phone's none
async function open(st, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + ct.path + "/?story=1&flow");
  await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
  await page.evaluate(([s, wide]) => window.postMessage({ type: "sfworks:cc-state", state: s, duration: 0,
    pad: wide ? { top: 20, right: 20, bottom: 20, left: 440 } : { top: 12, right: 12, bottom: 12, left: 12 },
    cover: wide ? { top: 20, left: 20, right: 420, bottom: 220 } : null }, "*"), [st, w > 500]);
  await page.waitForTimeout(5000);
  return { page, errors };
}

try {
  for (const [name, st] of FLOWS) {
    const want = [...new Set([st.school, ...(st.schools || [])].filter(Boolean))];
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const tag = `${name} @${w}`, { page, errors } = await open(st, w, h);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, cv = map.getCanvas(), W = cv.clientWidth, H = cv.clientHeight, mr = cv.getBoundingClientRect();
        const ctx = document.createElement("canvas").getContext("2d"), size = map.getLayoutProperty("cc-school-label", "text-size");
        ctx.font = `bold ${size}px "Noto Sans", sans-serif`;
        const labels = map.queryRenderedFeatures({ layers: ["cc-school-label"] }).map((f) => {
          const p = map.project(f.geometry.coordinates), a = f.properties.anc || "center", d = (f.properties.rad || 0) * size;
          const tw = 1.1 * ctx.measureText(f.properties.name).width, th = 1.2 * size;
          // MapLibre's radial offset: d along a side, d / sqrt 2 along each axis at a corner
          const dg = a.includes("-") ? d / Math.SQRT2 : d;
          const ox = a.includes("left") ? dg : a.includes("right") ? -dg : 0, oy = a.startsWith("top") ? dg : a.startsWith("bottom") ? -dg : 0;
          const x0 = a.includes("left") ? p.x + ox : a.includes("right") ? p.x + ox - tw : p.x - tw / 2;
          const y0 = a.startsWith("top") ? p.y + oy : a.startsWith("bottom") ? p.y + oy - th : p.y - th / 2;
          return { name: f.properties.name, x0, x1: x0 + tw, y0, y1: y0 + th, ring: [p.x - 12, p.y - 12, p.x + 12, p.y + 12] };
        });
        const k = document.querySelector(".cct-key"), kr = k && k.offsetParent && k.innerHTML ? k.getBoundingClientRect() : null;
        return { W, H, labels, key: kr ? [kr.left - mr.left, kr.top - mr.top, kr.right - mr.left, kr.bottom - mr.top] : null };
      });
      const names = r.labels.map((l) => l.name);
      check(want.every((n) => names.includes(n)), `${tag}: every school named (${want.filter((n) => !names.includes(n)).join(", ") || "all " + want.length})`);
      const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      for (const l of r.labels) {
        const box = [l.x0, l.y0, l.x1, l.y1];
        check(l.x0 >= 0 && l.x1 <= r.W && l.y0 >= 0 && l.y1 <= r.H, `${tag}: "${l.name}" fully on screen ([${box.map(Math.round)}] in ${r.W}x${r.H})`);
        const other = r.labels.filter((m) => m !== l && (meet(box, [m.x0, m.y0, m.x1, m.y1]) || meet(box, m.ring))).map((m) => m.name);
        check(!other.length, `${tag}: "${l.name}" clear of the other schools' names and rings (${other.join(", ")})`);
        check(!r.key || !meet(box, r.key), `${tag}: "${l.name}" clear of the key`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `schools-${name.replace(/\W+/g, "-")}-${w}.png`) });
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      await page.close();
    }
  }
  // the single-pane option: Key Routes [3]'s "By high school" alone, and both without it
  for (const [st, label] of [[keyRoutes[3] || { layer: "pair", group: "school", measure: "crowd", pane: "school" }, "Key Routes [3]"], [{ layer: "pair", group: "school", measure: "crowd" }, "pair without pane"]]) {
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const tag = `${label} @${w}`, { page, errors } = await open(st, w, h);
      const r = await page.evaluate(() => {
        const fig = document.querySelector("figure.cct"), panes = [...fig.querySelectorAll(".cct-pane")].map((p) => {
          const m = p.querySelector("[data-pair]"), b = m.getBoundingClientRect();
          return { k: m.getAttribute("data-pair"), title: p.querySelector("p").textContent, hidden: p.hidden || getComputedStyle(p).display === "none", w: b.width, h: b.height };
        });
        return { pane: fig.getAttribute("data-pane"), drawn: fig.getAttribute("data-drawn"), panes, W: (() => { const b = fig.querySelector(".cct-pair"), cs = getComputedStyle(b); return b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); })() };
      });
      const sch = r.panes.find((p) => p.k === "school"), dis = r.panes.find((p) => p.k === "district");
      if (st.pane === "school") {
        check(r.pane === "school" && !sch.hidden && dis.hidden, `${tag}: only the "${sch.title}" map shows (${JSON.stringify(r.panes.map((p) => [p.title, p.hidden]))})`);
        check(sch.w > 0.6 * r.W && sch.h > 200, `${tag}: it fills the room (${Math.round(sch.w)}x${Math.round(sch.h)} of the ${Math.round(r.W)}px room)`);
        check(+String(r.drawn).split("+")[0] > 10, `${tag}: a bubble for each high school drawn (${r.drawn})`);
      } else {
        check(!sch.hidden && !dis.hidden && String(r.drawn).split("+").every((n) => +n > 5), `${tag}: both maps show (${r.drawn})`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pair-${label.replace(/\W+/g, "-")}-${w}.png`) });
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nmuni-crowded-school-labels-browser-test: all passed");
