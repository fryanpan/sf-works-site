#!/usr/bin/env node
// The Muni dashboard's two rush-hour overview maps (src/muni-peak-maps.mjs), and its "Who has crowded commutes"
// bubble map (src/muni-crowded-commutes.mjs), in a real browser: scrolled to, each one
// draws its stop to stop stretches. Bryan, 2026-12-06, on the board copy: "The map didn't load". The board serves
// the site under a SITE_BASE_PATH prefix and nothing at the host's root, so a map that asks for /embed/muni/peak.js
// draws nothing there while sf-works.org draws fine.
//
// Runs twice: as sf-works.org serves the page, and as the board does, built with SITE_BASE_PATH and served only under
// that prefix (this script runs itself again with the variable set).
//
//   node tests/muni-overview-maps-browser-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium) and the network, for MapLibre and the basemap.
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const SELF = fileURLToPath(import.meta.url);
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
const { withBase } = await import("../scripts/site-files.mjs");
const muni = await import("../src/pages/transportation-muni-performance.mjs");
const embed = await import("../src/pages/embed-muni.mjs");

const files = new Map([[BASE + "/transportation/muni/performance/", { body: withBase(muni.render()), type: "text/html; charset=utf-8" }]]);
for (const pg of embed.pages()) files.set(BASE + pg.path, { body: pg.html, type: "text/javascript" });
const server = http.createServer((req, res) => {
  const f = files.get(new URL(req.url, "http://x").pathname);
  if (!f) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": f.type }).end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}${BASE}/transportation/muni/performance/`;

const browser = await chromium.launch();
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  for (const metric of ["crowd", "ewt"]) {
    const fig = page.locator(`figure[data-peak="${metric}"]`);
    await fig.scrollIntoViewIfNeeded();
    const drawn = await page.waitForFunction((m) => {
      const f = document.querySelector(`figure[data-peak="${m}"]`);
      return +f.getAttribute("data-drawn") || /didn't load/.test(f.textContent) && -1;
    }, metric, { timeout: 60000 }).then((h) => h.jsonValue(), () => 0);
    const where = BASE ? "board copy" : "sf-works.org copy";
    if (drawn > 100) console.log(`ok: ${where}, ${metric} map draws ${drawn} stretches`);
    else { failed++; console.error(`FAIL: ${where}, the ${metric} map drew ${drawn === -1 ? "nothing (\"The map didn't load.\")" : drawn + " stretches"}${errors.length ? "; " + errors.join("; ") : ""}`); }
    // The AM/PM peak picker redraws the map from the other peak's figures.
    if (drawn > 100) {
      await page.evaluate((m) => document.querySelector(`figure[data-peak="${m}"]`).removeAttribute("data-drawn"), metric);
      await fig.locator('.mu-peak-pick button[data-pk="am"]').click();
      const am = await page.waitForFunction((m) => +document.querySelector(`figure[data-peak="${m}"]`).getAttribute("data-drawn"), metric, { timeout: 30000 }).then((h) => h.jsonValue(), () => 0);
      const pk = await fig.getAttribute("data-pk");
      if (am > 100 && pk === "am") console.log(`ok: ${where}, ${metric} map's AM peak draws ${am} stretches`);
      else { failed++; console.error(`FAIL: ${where}, the ${metric} map's AM peak drew ${am} stretches (data-pk ${pk})`); }
    }
    // The crowding key's slider (src/seq-key.mjs): three steps up from the keyboard hides every stretch under 30%.
    if (drawn > 100 && metric === "crowd") {
      const before = await fig.getAttribute("data-drawn");
      await page.evaluate(() => document.querySelector('figure[data-peak="crowd"]').removeAttribute("data-drawn"));
      // Web Awesome's wa-slider takes keys on its inner role=slider, where Tab lands; focusing the host lands nowhere
      await page.evaluate((sel) => { const e = document.querySelector(sel); ((e.shadowRoot && e.shadowRoot.querySelector("[role=slider]")) || e).focus(); }, "#crowd-min");
      for (let k = 0; k < 3; k++) await page.keyboard.press("ArrowRight");
      const n = await page.waitForFunction(() => +document.querySelector('figure[data-peak="crowd"]').getAttribute("data-drawn"), null, { timeout: 30000 }).then((h) => h.jsonValue(), () => 0);
      const low = await page.evaluate(() => {
        const map = document.querySelector('figure[data-peak="crowd"] .mu-peak-map').sfGL;
        const v = map.queryRenderedFeatures({ layers: ["s"] }).map((f) => f.properties.v);
        return v.length ? Math.min(...v) : null;
      });
      const faded = await fig.locator(".sk-c.off").count();
      const url = new URL(page.url()).searchParams.get("crowdmin");
      if (n > 0 && n < +before && low >= 0.3 && faded === 3 && url === "30") console.log(`ok: ${where}, the crowding slider at 30% leaves ${n} of ${before} stretches, lowest ${low}`);
      else { failed++; console.error(`FAIL: ${where}, the crowding slider at 30%: ${n} of ${before} stretches drawn, lowest ${low}, ${faded} steps faded, crowdmin=${url}`); }
    }
  }
  // "Who has crowded commutes": a bubble per neighborhood, and the AM/PM picker swaps the figures in place.
  {
    const where = BASE ? "board copy" : "sf-works.org copy";
    const fig = page.locator("figure.mu-cc");
    await fig.scrollIntoViewIfNeeded();
    const drawn = await page.waitForFunction(() => {
      const f = document.querySelector("figure.mu-cc");
      return +f.getAttribute("data-drawn") || /didn't load/.test(f.textContent) && -1;
    }, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => 0);
    if (drawn >= 30) console.log(`ok: ${where}, crowded commutes map draws ${drawn} bubbles`);
    else { failed++; console.error(`FAIL: ${where}, the crowded commutes map drew ${drawn === -1 ? "nothing" : drawn + " bubbles"}${errors.length ? "; " + errors.join("; ") : ""}`); }
    // the neighborhood outlines draw, and under the bubbles (Bryan, 2026-12-07)
    const hood = await page.evaluate(() => {
      const m = document.querySelector("figure.mu-cc .mu-cc-map").sfGL, ids = m.getStyle().layers.map((l) => l.id);
      return { at: ids.indexOf("cc-hood"), bubbles: ids.indexOf("cc"), drawn: m.getLayer("cc-hood") ? m.queryRenderedFeatures({ layers: ["cc-hood"] }).length : 0 };
    });
    if (hood.at >= 0 && hood.at < hood.bubbles && hood.drawn > 0) console.log(`ok: ${where}, neighborhood outlines draw under the bubbles`);
    else { failed++; console.error(`FAIL: ${where}, neighborhood outlines: ${JSON.stringify(hood)}`); }
    await fig.locator('.mu-peak-pick button[data-pk="am"]').click();
    const am = await page.evaluate(() => {
      const f = document.querySelector("figure.mu-cc");
      return { pk: f.getAttribute("data-pk"), line: [...f.querySelectorAll(".map-title span.pk")].filter((s) => !s.hidden).map((s) => s.textContent).join(""), url: location.search };
    });
    const D = JSON.parse(await page.locator("#mu-cc-data").textContent());
    if (am.pk === "am" && /transit commuters/.test(am.line) && am.url.includes("commute=am")) console.log(`ok: ${where}, the AM peak shows "${am.line}"`);
    else { failed++; console.error(`FAIL: ${where}, the crowded commutes AM pick: ${JSON.stringify(am)}`); }
    if (!(D.hoods.length >= 30)) { failed++; console.error(`FAIL: ${where}, ${D.hoods.length} neighborhoods in the map's data`); }
  }
} finally {
  await browser.close();
  server.close();
}

if (!BASE) {
  const r = spawnSync(process.execPath, [SELF], { stdio: "inherit", env: { ...process.env, SITE_BASE_PATH: "/board/apps/site" } });
  if (r.status !== 0) failed++;
}
if (failed) process.exit(1);
if (!BASE) console.log("muni-overview-maps-browser-test: ok");
