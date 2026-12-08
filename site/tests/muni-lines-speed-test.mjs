#!/usr/bin/env node
// Tests that the Muni Lines page (/transportation/muni/lines/) stays light enough to open quickly, and that picking a
// line answers quickly. Bryan, 2026-12-08, on the board: "It takes a really long time to load the "Lines" page?" and
// "It takes a really long time to open up a single line". The page was 1.84 MB of HTML with 842 inline SVGs (three
// sparklines a row for every line in all five periods) and a 448 kB inline map JSON.
//
//   node site/tests/muni-lines-speed-test.mjs             the page's weight and its sparklines (part of `npm run check`)
//   node site/tests/muni-lines-speed-test.mjs --browser   also times it in Chromium, CPU slowed 4x
//
// The weight part checks the HTML's bytes, its inline SVG count and the map JSON's bytes against the budgets below,
// and that every sparkline the page leaves to its script (another period's, in data-sp) unpacks to the path Plot drew.
// The browser part serves the rendered page, and checks the first paint and the list's first row against FIRST_MS,
// and that a click on a line's row outlines its stops on the map within OPEN_MS (no task over LONG_MS on the way).
// LINES_MODULE=<file> tests another copy of the page module (how the before figures were taken).
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { parseHTML } from "linkedom";

import { ROOT } from "../scripts/lib/repo.mjs";

export const BUDGET = { HTML_BYTES: 1_100_000, SVGS: 200, MAP_JSON_BYTES: 260_000, FIRST_MS: 2500, OPEN_MS: 400, LONG_MS: 200 };

const mod = process.env.LINES_MODULE || path.join(ROOT, "site", "src", "pages", "transportation-muni-lines.mjs");
const page = await import(mod);
const html = page.render();
const svgs = (html.match(/<svg[\s>]/g) || []).length;
const mapJson = /<script type="application\/json" id="ml-data">([\s\S]*?)<\/script>/.exec(html)?.[1] || "";
console.log(`muni-lines-speed-test: HTML ${html.length} bytes (budget ${BUDGET.HTML_BYTES}), ${svgs} inline SVGs (budget ${BUDGET.SVGS}), map JSON ${mapJson.length} bytes (budget ${BUDGET.MAP_JSON_BYTES})`);
const fails = [];
const want = (ok, what) => { if (!ok) fails.push(what); };
want(html.length <= BUDGET.HTML_BYTES, `the page is ${html.length} bytes of HTML, over its ${BUDGET.HTML_BYTES}`);
want(svgs <= BUDGET.SVGS, `the page has ${svgs} inline SVGs, over its ${BUDGET.SVGS}`);
want(mapJson.length > 0 && mapJson.length <= BUDGET.MAP_JSON_BYTES, `the map's inline JSON is ${mapJson.length} bytes, over its ${BUDGET.MAP_JSON_BYTES}`);

// Every sparkline the script draws later unpacks to the path Plot drew for it, to a tenth of a pixel.
{
  const { DEFAULT, sparkRiders, sparkWaitAll, sparkOnTime, sparkFor, data } = await import(path.join(ROOT, "site", "src", "muni.mjs"));
  const { document } = parseHTML(html);
  const unpackSrc = /function unpack\(code\) \{[\s\S]*?\n {2}\}/.exec(html)?.[0];
  if (!unpackSrc && !svgs) fails.push("no unpack() in the page's script");
  const unpack = unpackSrc && new Function(`${unpackSrc}; return unpack;`)();
  const nums = (d) => (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  const plotPath = (svg) => /<path d="([^"]*)"/.exec(svg)?.[1];
  const row = (w, line) => data.allService.windows[w].lines.find((r) => r.line === line);
  const expected = (w, line, cls) => {
    if (cls === "ml-rs") return sparkRiders(line, w);
    if (cls === "ml-ss") return sparkFor(line, "mph", w, "Average speed over the period");
    const r = row(w, line);
    return r.show === "wait" ? sparkWaitAll(line, w) : r.show === "none" ? "" : sparkOnTime(line, w);
  };
  let checked = 0;
  for (const span of document.querySelectorAll("[data-sp], [data-same]")) {
    const w = span.closest(".wv").getAttribute("data-w"), line = span.closest("li").getAttribute("data-line");
    const cls = ["ml-rs", "ml-es", "ml-ss"].find((c) => span.classList.contains(c));
    const exp = plotPath(expected(w, line, cls));
    let got;
    if (span.hasAttribute("data-same")) {
      got = document.querySelector(`.wv[data-w="${DEFAULT}"] li[data-line="${line}"] .${cls} svg path`)?.getAttribute("d");
    } else got = unpack(span.getAttribute("data-sp").split("|")[0]);
    const a = nums(got || ""), b = nums(exp || "");
    const same = a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.051);
    want(same, `${line} ${cls} over ${w} days: the page's sparkline ${got} isn't Plot's ${exp}`);
    checked++;
  }
  console.log(`muni-lines-speed-test: ${checked} sparklines drawn by the script match Plot's`);
}

// ---- the browser part ------------------------------------------------------------------------------------------------
if (process.argv.includes("--browser")) {
  const { chromium } = await import("playwright");
  const server = http.createServer((req, res) => {
    if (new URL(req.url, "http://x").pathname.replace(/\/?$/, "/").endsWith("/transportation/muni/lines/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(html);
    } else { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${server.address().port}${page.path}/`;
  const browser = await chromium.launch();
  const OBS = () => { window.__long = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([e.startTime, e.duration]))).observe({ type: "longtask", buffered: true }); };
  // A shared runner's timings swing between runs, so each figure is the median of three loads.
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await ctx.addInitScript(OBS);
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url, { waitUntil: "load", timeout: 120000 });
    const first = await p.evaluate(() => {
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return { fcp: fcp ? fcp.startTime : Infinity, dcl: performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd };
    });
    const ready = await p.waitForFunction(() => { const m = document.querySelector(".ml-map")?.sfGL; return m && m.sfLoaded && m.getLayer("stops"); }, null, { timeout: 60000 }).then(() => true, () => false);
    let open = null;
    if (ready) {
      await p.evaluate(() => new Promise((ok) => { const m = document.querySelector(".ml-map").sfGL; if (m.loaded()) ok(); else m.once("idle", ok); setTimeout(ok, 10000); }));
      await p.waitForTimeout(500);
      // A click on the 14R's row, timed to the first frame that draws its stops outlined (the stops-on layer)
      open = await p.evaluate(() => new Promise((ok) => {
        const m = document.querySelector(".ml-map").sfGL, layer = m.getLayer("stops-on") ? "stops-on" : null;
        const li = [...document.querySelectorAll(".ml-list li")].find((l) => l.dataset.line === "14R" && l.offsetParent);
        window.__long = [];
        const t = performance.now();
        li.click();
        (function seen() {
          if (m.queryRenderedFeatures({ layers: [layer] }).filter((f) => (" " + f.properties.l + " ").includes(" 14R ")).length) ok({ ms: performance.now() - t, long: window.__long.filter((x) => x[0] >= t).map((x) => x[1]) });
          else if (performance.now() - t > 10000) ok({ ms: Infinity, long: [] });
          else requestAnimationFrame(seen);
        })();
      }));
    }
    runs.push({ ...first, open, errors });
    await ctx.close();
  }
  await browser.close(); server.close();
  const med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const fcp = med(runs.map((r) => r.fcp)), dcl = med(runs.map((r) => r.dcl));
  const open = med(runs.map((r) => r.open?.ms ?? Infinity)), long = med(runs.map((r) => Math.max(0, ...(r.open?.long || []))));
  console.log(`muni-lines-speed-test: first paint ${runs.map((r) => Math.round(r.fcp)).join(", ")} ms, DOMContentLoaded ${runs.map((r) => Math.round(r.dcl)).join(", ")} ms, opening the 14R ${runs.map((r) => Math.round(r.open?.ms ?? Infinity)).join(", ")} ms (longest task on the way ${runs.map((r) => Math.round(Math.max(0, ...(r.open?.long || [])))).join(", ")} ms), CPU 4x`);
  want(dcl <= BUDGET.FIRST_MS, `the page's HTML took ${Math.round(dcl)} ms to parse and run (DOMContentLoaded), over ${BUDGET.FIRST_MS} ms`);
  want(fcp <= BUDGET.FIRST_MS, `the first paint came at ${Math.round(fcp)} ms, over ${BUDGET.FIRST_MS} ms`);
  want(open <= BUDGET.OPEN_MS, `opening a line took ${Math.round(open)} ms to outline its stops, over ${BUDGET.OPEN_MS} ms`);
  want(long <= BUDGET.LONG_MS, `opening a line ran a ${Math.round(long)} ms task, over ${BUDGET.LONG_MS} ms`);
  const errs = runs.flatMap((r) => r.errors);
  want(!errs.length, `script errors: ${errs.slice(0, 2).join("; ")}`);
}

if (fails.length) { for (const f of fails) console.log("  FAIL " + f); process.exit(1); }
console.log("muni-lines-speed-test: ok");
