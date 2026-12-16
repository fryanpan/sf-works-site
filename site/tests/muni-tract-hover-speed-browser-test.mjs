#!/usr/bin/env node
// The Muni dashboard's census tract maps answer a hover quickly. Bryan, 2026-12-15: "Interaction is a bit slow when I
// hover. Can you make it faster?" Hovering moved the tract to the end of its map (a re-order of 241 paths, four maps)
// and faded every other tract one by one, so each hover repainted about 960 separately faded paths.
//   - moving the pointer across 80 tracts, the median frame after each hover stays under BUDGET ms;
//   - a hover leaves the maps' tracts in place (no re-order) and draws the highlight as one copy per map in a small
//     overlay drawing, with the map faded as a whole, so the 241 tracts don't repaint;
//   - a second hover on the same tract changes nothing in the panel.
//
//   node tests/muni-tract-hover-speed-browser-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium).
import http from "node:http";
import { chromium } from "playwright";

const BUDGET = Number(process.env.HOVER_BUDGET_MS || 34);
const { withBase } = await import("../scripts/site-files.mjs");
const muni = await import("../src/pages/transportation-muni.mjs");
const html = withBase(muni.render());
const server = http.createServer((req, res) => {
  if (new URL(req.url, "http://x").pathname !== "/transportation/muni/") { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/transportation/muni/`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(url);
  const FIG = '.mc-unit[data-level="tract"] figure.mc-maps-fig';
  await page.locator(FIG).first().scrollIntoViewIfNeeded();
  const r = await page.evaluate(async (FIG) => {
    const fig = document.querySelector(FIG), svg = fig.querySelector("svg.mc-tract-svg");
    const paths = [...svg.querySelectorAll("path[data-d]")];
    const order = () => [...fig.querySelectorAll("svg.mc-tract-svg")].map((s) => [...s.querySelectorAll("path[data-d]")].map((p) => p.getAttribute("data-d")).join()).join("|");
    const before = order();
    const frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
    await frame();
    const times = [];
    for (let i = 0; i < 80; i++) {
      const p = paths[(i * 7) % paths.length];
      const t0 = performance.now();
      p.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      await frame();
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p = paths[3];
    p.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    const panel = fig.parentElement.querySelector(".mc-rider .rp") || document.querySelector(".mc-rider .rp");
    const html1 = panel.innerHTML, node1 = panel.firstChild;
    p.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    const faded = [...fig.querySelectorAll("svg.mc-tract-svg path[data-d]")].map((e) => getComputedStyle(e).opacity);
    // each copy sits on its tract: the overlay's copy and the tract it copies share a box
    const hlBox = (sv) => { const o = sv.parentNode.querySelector(".mc-hlo path"), t = sv.querySelector('path[data-d][class~="hl"]'); if (!o || !t) return false; const a = o.getBoundingClientRect(), b = t.getBoundingClientRect(); return Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2 && Math.abs(a.width - b.width) < 2; };
    const aligned = [...fig.querySelectorAll("svg.mc-tract-svg")].every(hlBox);
    return { aligned,
      median: times[times.length >> 1], p90: times[Math.floor(times.length * 0.9)],
      sameOrder: order() === before, copies: fig.querySelectorAll(".mc-hlg path").length, maps: fig.querySelectorAll("svg.mc-tract-svg").length,
      fadedPaths: faded.filter((o) => +o < 1).length, samePanel: panel.innerHTML === html1 && panel.firstChild === node1,
    };
  }, FIG);
  console.log(`hover frame: median ${r.median.toFixed(1)} ms, 90th percentile ${r.p90.toFixed(1)} ms`);
  check(r.median < BUDGET, `the median frame after a hover is under ${BUDGET} ms (${r.median.toFixed(1)})`);
  check(r.aligned, "each map's highlight copy sits on its tract");
  check(r.sameOrder, "a hover leaves every map's tracts in their order");
  check(r.copies === r.maps, `the highlight is one copy per map (${r.copies} for ${r.maps} maps)`);
  check(r.fadedPaths === 0, "no tract is faded one by one (the map is, as a whole)");
  check(r.samePanel, "a second hover on the same tract leaves the panel alone");
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("muni-tract-hover-speed-browser-test: ok");
