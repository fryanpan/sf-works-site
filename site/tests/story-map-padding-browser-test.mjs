// A scroll story never asks its map to fit a view into less room than the map has. On a phone the convenience story
// asked for 45% of the frame's height on top of the room under its words, and MapLibre, with padding taller than its
// canvas, threw "Invalid LngLat object: (NaN, -90)" (CI, board convenience story at 390). flow-story.mjs and the
// convenience frame now keep 120 px of map each way whatever the padding asks for.
//
// For Part 1's scrolling stories (comfort, transit, convenience) at 390 by 844 and 360 by 640: step through every
// panel of every story and then Skip to End; every fitBounds any map in the page or its frames is given has finite
// padding that leaves the canvas some room, and nothing throws.
//
// Run: node tests/story-map-padding-browser-test.mjs. Needs Playwright's Chromium.

import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failed++; };

process.env.CONVENIENCE_ROUTES_DIR = path.join(SITE, "tests/fixtures/convenience-map-routes-bike-m/routes");
const { respond } = await import("../scripts/dev-render.mjs");
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    url.searchParams.set("noreload", "1");
    const r = await respond(new Request(url));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const PAGES = ["comfort", "transit", "convenience"].map((s) => `/transportation/safer-streets-whitepaper/part-1/${s}/`);

// In every frame: once MapLibre is there, note each fitBounds whose padding is not finite or leaves its canvas no room.
const WATCH = () => {
  window.__badFits = []; window.__fits = 0;
  const wrap = () => {
    const M = window.maplibregl && window.maplibregl.Map;
    if (!M || M.prototype.__watched) return !!M;
    const fit = M.prototype.fitBounds;
    M.prototype.fitBounds = function (b, o) {
      window.__fits++;
      const p = o && o.padding, cv = this.getCanvas(), w = cv.clientWidth, h = cv.clientHeight;
      const q = typeof p === "number" ? { top: p, bottom: p, left: p, right: p } : p || {};
      const v = ["top", "bottom", "left", "right"].map((k) => q[k] || 0);
      if (w > 0 && h > 0 && (!v.every(Number.isFinite) || v[0] + v[1] >= h || v[2] + v[3] >= w)) window.__badFits.push(`${JSON.stringify(q)} on ${w}x${h}`);
      return fit.call(this, b, o);
    };
    M.prototype.__watched = true;
    return true;
  };
  if (!wrap()) { const t = setInterval(() => { if (wrap()) clearInterval(t); }, 20); }
};

async function goTo(page, si, i, first) {
  const was = await page.evaluate((si) => document.querySelectorAll(".sm-story")[si].sfShown ?? null, si);
  await page.evaluate(([si, i]) => document.querySelectorAll(".sm-story")[si].sfStep(i), [si, i]);
  await page.waitForFunction(([si, was]) => { const b = document.querySelectorAll(".sm-story")[si]; return b.sfShown != null && b.sfShown !== was; }, [si, was], { timeout: first ? 40000 : 8000 }).catch(() => {});
  await page.waitForTimeout(900);
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const [w, h] of [[390, 844], [360, 640]]) for (const url of PAGES) {
    const slug = url.split("/").at(-2), errors = [];
    const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(WATCH);
    await page.goto(base + url, { waitUntil: "load" });
    const n = await page.evaluate(() => [...document.querySelectorAll(".sm-story")].map((b) => b.querySelectorAll(".fl-panel").length));
    for (const [si, count] of n.entries()) {
      for (let i = 0; i < count; i++) await goTo(page, si, i, i === 0);
      await page.evaluate((si) => { const x = document.querySelectorAll(".sm-story")[si].querySelector(".fl-exit"); if (x) x.click(); }, si);
      await page.waitForTimeout(1500);
    }
    const frames = await Promise.all(page.frames().map((f) => f.evaluate(() => ({ bad: window.__badFits || [], fits: window.__fits || 0 })).catch(() => ({ bad: [], fits: 0 }))));
    const bad = frames.flatMap((f) => f.bad), fits = frames.reduce((a, f) => a + f.fits, 0);
    check(!bad.length, `${slug} ${w}x${h}: every map fit leaves the map room (${fits} fits${bad.length ? "; " + bad.slice(0, 3).join("; ") : ""})`);
    check(!errors.length, `${slug} ${w}x${h}: no script errors${errors.length ? ": " + [...new Set(errors)].join("; ") : ""}`);
    await page.close();
  }
} finally { await browser.close(); server.close(); }
console.log(failed ? `\n${failed} failed` : "story-map-padding: all passed");
process.exit(failed ? 1 : 0);
