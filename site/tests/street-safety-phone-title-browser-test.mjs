// On a phone, the Street Safety map's "Early preview" badge sits clear of the count above it ("Showing 1,574 people
// injured, 179 killed"), which it overlapped (the map check Bryan asked for, 2026-12-09).
//
// And at 390x844 and 360x740 (the open chart covered downtown and the open filters took 60% of the screen):
//   - With the chart of causes open, all of San Francisco and Treasure Island shows between the Layer box and the key,
//     the chart starts under it and scrolls inside itself, and a tap downtown or anywhere else on land lands on the map.
//   - The open filters take at most a quarter of the screen, scroll inside themselves to every control, and keep the
//     controls' heights. Opening the filters folds the chart, and opening the chart folds the filters.
//   - None of the page's boxes, the Share button, the map's buttons or its credit line overlap, chart open or folded.
//   - On a laptop (1366x768) and a phone on its side (740x360) the chart and the filters stay where they were.
// SHOTS=<folder> keeps a screenshot of each.
//
// Run: node tests/street-safety-phone-title-browser-test.mjs. Needs Playwright's Chromium and the network.
import http from "node:http";
import { chromium } from "playwright";

const safety = await import("../src/pages/transportation-street-safety.mjs");
const files = new Map([[safety.path + "/", safety.render()]]);
for (const p of await safety.pages()) files.set(p.path, p.html);
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body == null ? "" : body);
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(`http://127.0.0.1:${server.address().port}${safety.path}/`);
await page.waitForSelector(".ss-maptitle .ss-count:not(:empty)", { timeout: 60000 });
const hit = await page.evaluate(() => {
  const b = document.querySelector(".ss-maptitle .early-preview").getBoundingClientRect();
  const r = document.createRange(); r.selectNodeContents(document.querySelector(".ss-maptitle .ss-count"));
  return [...r.getClientRects()].filter((t) => t.width && t.left < b.right && t.right > b.left && t.top < b.bottom - 0.5 && t.bottom > b.top + 0.5).map((t) => `${t.top} to ${t.bottom} against ${b.top} to ${b.bottom}`);
});
console.log(hit.length ? "FAIL the badge overlaps the count: " + hit.join("; ") : "ok: the badge clears the count");
await page.close();

let fail = hit.length ? 1 : 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const CITY = [[-122.515, 37.705], [-122.355, 37.835]];
// on land in each part of the city: the Financial District, Civic Center, the Mission, the Marina, the Richmond,
// the Sunset, Lake Merced, the Excelsior, the Bayview and Treasure Island
const PLACES = [[-122.4, 37.793], [-122.416, 37.779], [-122.418, 37.76], [-122.437, 37.802], [-122.49, 37.779], [-122.49, 37.75], [-122.483, 37.715], [-122.43, 37.722], [-122.39, 37.732], [-122.371, 37.825]];
const BOXES = { title: ".ss-maptitle .map-title-row h1", share: ".ss-maptitle .share-wrap", layer: "[data-layer]", filters: "[data-panel]", key: ".sm-legend", chart: "[data-chart]", buttons: ".sf-reset", zoom: ".maplibregl-ctrl-zoom-in", credit: ".maplibregl-ctrl-attrib" };
// in the Mission: near its north tip, its southwest and southeast corners and its middle
const MISSION = [[-122.4195, 37.7675], [-122.4225, 37.7495], [-122.4075, 37.7495], [-122.4155, 37.7585]];
const measure = (p, places = PLACES) => p.evaluate(({ CITY, PLACES, BOXES }) => {
  const m = document.querySelector(".ss-map .maplibregl-map, .ss-map.maplibregl-map") || [...document.querySelectorAll(".maplibregl-map")][0], mr = m.getBoundingClientRect(), at = (c) => { const q = m.sfGL.project(c); return [q.x + mr.left, q.y + mr.top]; };
  const box = {};
  for (const [k, q] of Object.entries(BOXES)) { const e = document.querySelector(q), r = e && e.getBoundingClientRect(); if (r && r.width && r.height) box[k] = [r.left, r.top, r.right, r.bottom].map(Math.round); }
  const [l, t] = at([CITY[0][0], CITY[1][1]]), [r, b] = at([CITY[1][0], CITY[0][1]]);
  const over = [], ks = Object.keys(box);
  ks.forEach((a, i) => ks.slice(i + 1).forEach((c) => { const x = box[a], y = box[c]; if (x[0] < y[2] && x[2] > y[0] && x[1] < y[3] && x[3] > y[1]) over.push(a + " and " + c); }));
  const blocked = PLACES.filter((c) => { const [x, y] = at(c), e = document.elementFromPoint(x, y); return !e || !m.contains(e) || !e.closest(".maplibregl-canvas-container"); });
  const ch = document.querySelector("[data-chart]"), ss = document.querySelector(".ss").getBoundingClientRect(), body = document.querySelector(".ss-body");
  return { box, city: [l, t, r, b].map(Math.round), map: [mr.left, mr.top, mr.right, mr.bottom].map(Math.round), over, blocked, under: Math.round(ss.bottom - mr.bottom), vw: innerWidth, vh: innerHeight,
    chart: { open: !ch.classList.contains("folded"), h: ch.clientHeight, full: ch.scrollHeight }, filters: { open: body.offsetHeight > 0, h: body.clientHeight, full: body.scrollHeight } };
}, { CITY, PLACES: places, BOXES });
const shot = async (p, n) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/phone-${n}.png` }); };
const open = async (w, h, hash = "") => {
  const p = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
  await p.goto(`http://127.0.0.1:${server.address().port}${safety.path}/${hash}`);
  await p.waitForFunction(() => { const c = document.querySelector("[data-chart]"), m = document.querySelector(".maplibregl-map"); return c && !c.hidden && c.querySelector(".sm-chart-pick option") && m && m.sfGL && m.sfGL.loaded(); }, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  return p;
};
const toggleFilters = async (p) => { await p.locator("[data-toggle]").tap(); await p.waitForTimeout(800); };
for (const [w, h] of [[390, 844], [360, 740]]) {
  const L = `${w}x${h}`, p = await open(w, h), start = await measure(p);
  check(!start.over.length, `${L}: with the chart and the filters folded, no boxes overlap (${start.over.join(", ") || "clear"})`);
  await p.locator(".sm-chart-fold").tap();
  await p.locator(".sm-chart-pick").selectOption("by-cause");
  await p.waitForFunction(() => document.querySelectorAll("[data-chart] .sm-hit").length > 8, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  const c = await measure(p); await shot(p, `${L}-cause-chart`);
  check(c.city[3] <= c.box.chart[1], `${L}: the chart of causes starts below the city (chart from ${c.box.chart[1]}, city to ${c.city[3]})`);
  check(c.city[1] >= c.box.layer[3] - 1 && c.city[3] <= c.box.key[1] + 1 && c.city[0] >= 0 && c.city[2] <= c.vw, `${L}: the whole city shows between the Layer box and the key (${c.city.join(", ")}; from ${c.box.layer[3]} to ${c.box.key[1]})`);
  check(!c.blocked.length, `${L}: with the chart open, a tap downtown or anywhere on land reaches the map (blocked at ${c.blocked.map(String).join("; ") || "none"})`);
  check(!c.over.length, `${L}: with the chart open, no boxes overlap (${c.over.join(", ") || "clear"})`);
  check(c.chart.full > c.chart.h && c.box.chart[3] <= c.vh, `${L}: the chart scrolls inside its box (${c.chart.full} px in ${c.chart.h})`);
  const last = await p.evaluate(() => { const b = document.querySelector("[data-chart]"), hits = b.querySelectorAll(".sm-hit"), e = hits[hits.length - 1]; b.scrollTop = b.scrollHeight; const r = e.getBoundingClientRect(), q = b.getBoundingClientRect(), f = b.querySelector(".sm-chart-fold").getBoundingClientRect(); return { bar: r.top >= q.top && r.bottom <= q.bottom, hide: f.top >= q.top && f.bottom <= q.bottom }; });
  check(last.bar && last.hide, `${L}: the last bar scrolls into view and Hide stays in view (${JSON.stringify(last)})`);
  await toggleFilters(p);
  const f = await measure(p), fh = f.box.filters[3] - f.box.filters[1]; await shot(p, `${L}-filters`);
  check(f.filters.open && !f.chart.open, `${L}: opening the filters folds the chart`);
  check(fh <= f.vh / 4, `${L}: the open filters take at most a quarter of the screen (${fh} of ${f.vh} px, ${Math.round((100 * fh) / f.vh)}%)`);
  check(!f.over.length, `${L}: with the filters open, no boxes overlap (${f.over.join(", ") || "clear"})`);
  const reach = await p.evaluate(() => {
    const body = document.querySelector(".ss-body"), out = [], short = [];
    const all = [...body.querySelectorAll("wa-select, wa-slider, .ss-field-open, .ss-cause-field")].filter((e) => e.offsetHeight && !e.closest("wa-popover"));
    for (const e of all) {
      e.scrollIntoView({ block: "end" });
      const r = e.getBoundingClientRect(), q = body.getBoundingClientRect();
      if (r.top < q.top - 1 || r.bottom > q.bottom + 1) out.push(e.className);
      const t = e.matches("wa-select") ? e.shadowRoot.querySelector("[part~=combobox]") : e.matches("wa-slider") ? null : e;
      if (t && t.getBoundingClientRect().height < 31.5) short.push(e.className + " " + Math.round(t.getBoundingClientRect().height));
    }
    return { n: all.length, out, short };
  });
  check(reach.n >= 8 && !reach.out.length && f.filters.full > f.filters.h, `${L}: each of the ${reach.n} filters scrolls into view whole (${reach.out.join(", ") || "all do"})`);
  check(!reach.short.length, `${L}: the filters' fields are still 32 px tall (${reach.short.join(", ") || "all are"})`);
  await p.locator(".sm-chart-fold").dispatchEvent("click"); await p.waitForTimeout(800);
  const g = await measure(p);
  // a tapped bar sets a filter, which adds a line to the title and the Reset filters button beside Filters
  await p.locator("[data-chart] .sm-hit").first().tap(); await p.waitForTimeout(800);
  const k = await measure(p); await shot(p, `${L}-cause-picked`);
  check(await p.locator("[data-reset-filters]").isVisible() && !k.over.length && !k.blocked.length && k.chart.open, `${L}: with a cause picked, the city is still clear (${k.over.join(", ") || "no overlaps"}; blocked at ${k.blocked.map(String).join("; ") || "none"})`);
  await p.locator("[data-reset-filters]").tap(); await p.waitForTimeout(400);
  check(g.chart.open && !g.filters.open, `${L}: opening the chart folds the filters`);
  await p.locator(".sm-chart-fold").tap(); await p.waitForTimeout(1200);
  const z = await measure(p);
  check(z.city.every((v, i) => Math.abs(v - start.city[i]) <= 2), `${L}: folding the chart puts the city back where it was (${z.city.join(", ")}; ${start.city.join(", ")})`);
  await p.close();
  const q = await open(w, h, "#hood=Mission");
  await q.locator(".sm-chart-fold").tap(); await q.waitForTimeout(1500);
  const n = await measure(q, MISSION); await shot(q, `${L}-mission-chart`);
  check(!n.blocked.length && !n.over.length, `${L}: a neighborhood's map is clear of the boxes with the chart open (blocked at ${n.blocked.map(String).join("; ") || "none"}; ${n.over.join(", ") || "no overlaps"})`);
  await q.close();
}
for (const [w, h] of [[1366, 768], [740, 360]]) {
  const L = `${w}x${h}`, p = await open(w, h);
  if (w < 760) { await p.locator(".sm-chart-fold").tap(); await p.waitForTimeout(400); await toggleFilters(p); }
  const o = await measure(p); await shot(p, L);
  check(o.under === 0 && o.chart.h > 100 && o.filters.open, `${L}: the map keeps its full height, with the chart and the filters both open over it`);
  const fh = o.box.filters[3] - o.box.filters[1];
  check(w < 760 || fh > o.vh / 2, `${L}: the filters keep their height (${fh} px)`);
  await p.close();
}
await browser.close(); server.close();
if (fail) { console.log(`${fail} failed`); process.exit(1); }
// A tapped crash clear of the card, the date by layer, the count under a hovered bar, the chart's label, the Area list.
await import("./street-safety-map-agrees-browser-test.mjs");
// The traffic layer's folded chart and filters, the shorter headlines, the ring on a tapped crash, the card clear of Share.
await import("./street-safety-clear-layers-browser-test.mjs");
// The site's Share popover, which this map's title holds: whole on screen and on top, here and on the other map tools.
await import("./share-popover-browser-test.mjs");
