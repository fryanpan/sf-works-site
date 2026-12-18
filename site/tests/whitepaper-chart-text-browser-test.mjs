#!/usr/bin/env node
// Three of the white paper's charts, in a real browser at desktop and phone widths (a live walk, 2026-12-12):
//   - the front page's "Car miles per person per day" (data/embeds/intro-core.html): the Climate Action Plan goal's
//     label runs through neither the data line, its dots, nor the value and note labels;
//   - the bar chart on Part 1's Economic Impacts section (a <PlotChart>, src/md-components.mjs): every word on it is
//     drawn at 11px or more, at 1366 and on a 390px phone, where the doc's 640px chart once shrank to about 7px;
//   - the bike comfort chart on Part 1's comfort section (data/embeds/bike-comfort-types.html): it says "Hover on a
//     bar" with a mouse and "Tap a bar" on a touch screen.
// Then it runs mermaid-phone-text-browser-test.mjs, for every Mermaid diagram on the site.
//
//   node tests/whitepaper-chart-text-browser-test.mjs [--shots <dir>]
//
// Needs Playwright's Chromium. Runs from the page modules and the saved figure pages, with no build.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const SITE = path.resolve(import.meta.dirname, "..");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const { mdPages, renderPage } = await import(path.join(SITE, "src", "md-pages.mjs"));
const costs = mdPages().find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1/costs");
if (!costs) throw new Error("no Part 1 Economic Impacts section page");
const pages = {
  "/costs": renderPage(costs, { feedbackOn: false }),
  "/intro-core": fs.readFileSync(path.join(SITE, "data", "embeds", "intro-core.html"), "utf8"),
  "/bike-comfort-types": fs.readFileSync(path.join(SITE, "data", "embeds", "bike-comfort-types.html"), "utf8"),
};
const server = http.createServer((req, res) => {
  const body = pages[new URL(req.url, "http://x").pathname];
  if (body == null) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const browser = await chromium.launch();
const open = async (w, at, touch = w < 600) => {
  const page = await browser.newPage({ viewport: { width: w, height: 844 }, isMobile: touch, hasTouch: touch });
  // fonts and the chart libraries from their CDNs are let through; analytics and the like are not needed
  await page.route(/userback\.io|googletagmanager|google-analytics/, (r) => r.abort());
  await page.goto(`${base}${at}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  return page;
};

try {
  // 1. The goal's label is clear of the line, at the frame widths the front page gives it: the desktop column (two
  //    charts side by side, then one) and phones.
  for (const w of [1366, 720, 640, 560, 390, 358, 320]) {
    const page = await open(w, "/intro-core");
    const r = await page.evaluate(() => {
      const el = [...document.querySelectorAll("svg text")].find((t) => /Climate Action Plan goal/.test(t.textContent));
      if (!el) return null;
      const svg = el.ownerSVGElement, lab = el.getBBox();
      const hit = (x, y, pad) => x >= lab.x - pad && x <= lab.x + lab.width + pad && y >= lab.y - pad && y <= lab.y + lab.height + pad;
      const out = [];
      for (const pl of svg.querySelectorAll("polyline")) {
        const pts = pl.getAttribute("points").trim().split(/\s+/).map((p) => p.split(",").map(Number));
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.ceil(Math.hypot(bx - ax, by - ay));
          for (let k = 0; k <= n; k++) if (hit(ax + (bx - ax) * k / n, ay + (by - ay) * k / n, 1)) { out.push(`line segment ${i}`); break; }
        }
      }
      for (const c of svg.querySelectorAll("circle")) if (hit(+c.getAttribute("cx"), +c.getAttribute("cy"), +c.getAttribute("r"))) out.push("a dot");
      for (const t of svg.querySelectorAll("text")) {
        if (t === el) continue;
        const b = t.getBBox();
        if (b.x < lab.x + lab.width + 6 && b.x + b.width + 6 > lab.x && b.y < lab.y + lab.height && b.y + b.height > lab.y) out.push(`label "${t.textContent}"`);
      }
      const goal = [...svg.querySelectorAll("line[stroke-dasharray]")][0];
      const gy = goal ? +goal.getAttribute("y1") : NaN;
      return { out, near: Math.min(Math.abs(lab.y - gy), Math.abs(lab.y + lab.height - gy)) };
    });
    check(r !== null, `${w}: the car miles chart has its goal label`);
    if (r) {
      check(r.out.length === 0, `${w}: the goal label crosses nothing${r.out.length ? ` (it crosses ${[...new Set(r.out)].join(", ")})` : ""}`);
      check(r.near <= 20, `${w}: the goal label sits by its line (${r.near.toFixed(0)}px off)`);
    }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `intro-core-${w}.png`), fullPage: true });
    await page.close();
  }

  // 2. Every word on the Economic Impacts bar chart reads at 11px or more.
  for (const w of [1366, 390, 320]) {
    const page = await open(w, "/costs");
    const r = await page.evaluate(() => {
      const fig = document.querySelector("figure.md-chart");
      const svgs = [...fig.querySelectorAll("svg")].filter((s) => s.getBoundingClientRect().width > 0);
      const sizes = [];
      for (const svg of svgs) {
        const vb = svg.viewBox.baseVal, scale = vb && vb.width ? svg.getBoundingClientRect().width / vb.width : 1;
        for (const t of svg.querySelectorAll("text")) {
          if (!t.textContent.trim() || t.getBoundingClientRect().width === 0) continue;
          sizes.push({ text: t.textContent.trim(), px: parseFloat(getComputedStyle(t).fontSize) * scale });
        }
      }
      const right = Math.max(...svgs.map((s) => s.getBoundingClientRect().right));
      return { shown: svgs.length, sizes, fits: right <= document.documentElement.clientWidth };
    });
    check(r.shown === 1, `${w}: the bar chart shows one copy (${r.shown})`);
    const small = r.sizes.filter((s) => s.px < 11);
    check(r.sizes.length >= 8 && small.length === 0, `${w}: all ${r.sizes.length} words on the bar chart are 11px or more${small.length ? `; smallest "${small[0].text}" at ${Math.min(...small.map((s) => s.px)).toFixed(1)}px` : ""}`);
    check(r.fits, `${w}: the bar chart fits the screen`);
    for (const k of ["KSI collisions", "Other: congestion, climate, air, noise", "$548M"]) check(r.sizes.some((s) => s.text === k), `${w}: the bar chart says "${k}"`);
    if (SHOTS) await page.locator("figure.md-chart").screenshot({ path: path.join(SHOTS, `costs-chart-${w}.png`) });
    await page.close();
  }

  // 3. The bike comfort chart's hint names the gesture the screen has.
  for (const [w, touch, want] of [[1366, false, "Hover on a bar to see an example image"], [390, true, "Tap a bar to see an example image"]]) {
    const page = await open(w, "/bike-comfort-types", touch);
    const said = (await page.locator(".sub").innerText()).replace(/\s+/g, " ").trim();
    check(said === want, `${w}${touch ? " touch" : ""}: the hint says "${want}" (it says "${said}")`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
// The Mermaid diagrams' words, held to 12px on a phone. Run from here, so this test's step in checks.yml runs both.
await import("./mermaid-phone-text-browser-test.mjs");
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("whitepaper-chart-text: ok");
