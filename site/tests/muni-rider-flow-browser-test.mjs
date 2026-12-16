#!/usr/bin/env node
// The riders' hover panel and click flow (src/muni-riders.mjs) in a real browser, in all three places that use them.
// Bryan, 2026-12-08, on the Who Rides Crowded Buses map: "When I click on a particular place, I should get a Sankey like
// diagram that follows transit routes with width representing number of riders on board at each point of the transit
// line and color representing degree of crowding. With labels for key lines. Hovering should also show key lines and
// bar charts that show the KPI for each metric"; on the Muni dashboard's small multiples: "Make the same changes here
// ... built on the same shared components and data"; and for the story's step 2: "Sankey diagram should include line
// labels using standard colors and iconography directly on the map. Wherever the diagram branches, show % and number
// of riders."
//
// At 1366 by 900 and 390 by 844:
//   crowding map    hovering a neighborhood's bubble shows a panel with its name, top lines and four bars, each with
//                   the city's tick; clicking it adds a flow layer whose stretches carry different rider counts (so
//                   different widths), route badges along the top lines and branch labels; clicking empty map closes
//                   it; neither the panel nor anything else covers the map
//   small multiples hovering District 11 shows its panel with four bars and the same figures as the page's own row;
//                   clicking draws its flow inside the map clicked, widths varying, top lines labelled, the district
//                   outlined, with no separate flow map (Bryan, 2026-12-09: "Can you show key
//                   lines sankey in the same maps instead of a separate map"); clicking it again clears it; Close
//                   clears it; the panel covers none of the maps
//   story frame     step 2's state (District 11, lines by crowding) draws District 11's flow with badges and labels
//   and in each, the top lines say they count the riders we route, and grey says no crowding readings, which takes in
//   some bus stretches as well as trains, the F and cable cars
//
//   node tests/muni-rider-flow-browser-test.mjs [--shots <dir>]
//
// Needs Playwright's Chromium and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { NO_READINGS_LABEL } from "../src/muni-riders.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const { withBase } = await import("../scripts/site-files.mjs");
const muni = await import("../src/pages/transportation-muni.mjs");
const ct = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const files = new Map([["/transportation/muni/", withBase(muni.render())], [ct.path + "/", ct.render()]]);
const flows = typeof ct.pages === "function" ? ct.pages() : [];
for (const f of flows) files.set(f.path, f.html);
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, body = files.get(u);
  if (body == null) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": u.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
const { riders } = await import("../src/muni-community.mjs");
const d11 = riders("commute").find((r) => r.label === "District 11");

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
check(flows.length > 40, `the crowding map publishes a flow file per area (${flows.length})`);
const overlap = (a, b) => !(a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right);
// what a map's flow layer draws: rendered stretches, their distinct rider counts, whether the width reads riders, the
// badges and the branch labels
const FLOW = (sel) => {
  const map = document.querySelector(sel).sfGL;
  if (!map || !map.getLayer("rf-line")) return { n: 0 };
  // the layer's features (MapLibre's rendered-feature query misses this layer on a non-interactive story map, so the
  // count is the source's, with the layer visible), and the badges along the top lines
  const fs = map.getSource("rf").serialize().data.features, vis = map.getLayoutProperty("rf-line", "visibility") !== "none";
  return { n: vis ? fs.length : 0, widths: new Set(fs.map((f) => f.properties.r)).size, byRiders: JSON.stringify(map.getPaintProperty("rf-line", "line-width")).includes('["get","r"]'),
    badges: fs.filter((f) => f.properties.top === 1).length, branches: map.getSource("rf-br").serialize().data.features.length };
};
const PANEL = (sel) => { const p = document.querySelector(sel); return p ? { text: p.textContent, bars: p.querySelectorAll(".rp-t").length, ticks: p.querySelectorAll(".rp-c").length, rect: p.getBoundingClientRect().toJSON() } : null; };

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 900], [390, 844]]) {
    // the crowding map
    let page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: w < 500 });
    let errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + ct.path + "/");
    const drew = await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.drawn > 0, null, { timeout: 60000 }).then(() => true, () => false);
    check(drew, `${w} map: draws its bubbles`);
    if (drew) {
      await page.waitForTimeout(500);
      const at = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, f = map.getSource("cc").serialize().data.features.find((x) => x.properties.name === "Outer Richmond");
        const p = map.project(f.geometry.coordinates), r = map.getCanvas().getBoundingClientRect();
        return { x: r.left + p.x, y: r.top + p.y };
      });
      if (w >= 500) {
        await page.mouse.move(at.x, at.y);
        await page.waitForTimeout(300);
        const p = await page.evaluate(PANEL, ".cct-panel");
        check(p && /Outer Richmond/.test(p.text) && p.bars === 4 && p.ticks >= 3 && /Top lines/.test(p.text), `${w} map: hovering the Outer Richmond shows its panel with four bars and the city's ticks (${p && p.bars} bars, ${p && p.ticks} ticks)`);
        check(p && /Top lines, of the [\d,]+ riders we route/.test(p.text), `${w} map: the hover panel's top lines say they count the riders we route`);
        await page.mouse.click(at.x, at.y);
      } else await page.touchscreen.tap(at.x, at.y);
      const flowed = await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.flow > 0, null, { timeout: 20000 }).then(() => true, () => false);
      await page.waitForTimeout(900);
      const f = await page.evaluate(FLOW, ".cct-map");
      check(flowed && f.n > 10 && f.widths > 5 && f.byRiders, `${w} map: clicking the Outer Richmond adds a flow layer, widths varying with riders (${f.n} stretches, ${f.widths} rider counts)`);
      check(f.badges > 0 && f.branches > 0, `${w} map: the flow carries route badges and branch labels (${f.badges} badges, ${f.branches} labels)`);
      const p2 = await page.evaluate(PANEL, ".cct-panel");
      check(p2 && p2.bars === 4 && /Outer Richmond/.test(p2.text) && /Close/.test(p2.text), `${w} map: the click (a first tap on a phone) shows the panel with four bars and Close`);
      check(p2 && p2.text.includes(NO_READINGS_LABEL) && !/readings \(trains/i.test(p2.text), `${w} map: the flow's grey legend names what has no figure, and doesn't say trains send no readings`);
      const m = await page.evaluate(() => document.querySelector(".cct-map").getBoundingClientRect().toJSON());
      check(!overlap(p2.rect, m), `${w} map: the panel covers none of the map`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `crowding-map-flow-${w}.png`), fullPage: false });
      await page.click(".cct-panel .rp-x");
      await page.waitForTimeout(800);
      check(await page.evaluate(() => !document.querySelector("figure.cct").dataset.flow && !document.querySelector(".cct-map").sfGL.getSource("rf").serialize().data.features.length), `${w} map: Close clears the flow`);
    }
    check(!errors.length, `${w} map: no script errors ${errors.join("; ")}`);
    await page.close();

    // the small multiples
    page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: w < 500 });
    errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "/transportation/muni/?area=district");   // tracts open since 2026-12-14; flows are by district
    const fig = page.locator("h4#commute-riders ~ .mc-area figure.mc-maps-fig[data-level=district]").first();
    await fig.scrollIntoViewIfNeeded();
    const c11 = fig.locator('.mc-map').first().locator('circle[data-d="11"]');
    // Bryan, 2026-12-15: "Click or tap on a tract to see details": a hover only highlights; a click opens the panel
    if (w >= 500) {
      await c11.hover();
      const p = await page.evaluate(PANEL, '.mc-unit[data-level=district] .mc-rider[data-group="commute"] .rp');
      check(p && p.bars === 0 && /Click or tap on a district to see details/.test(p.text), `${w} small multiples: hovering District 11 opens no panel, only the hint (${p && p.text})`);
      check(await page.evaluate(() => [...document.querySelectorAll('.mc-maps-fig[data-level=district] .hl[data-d]')].some((e) => e.getAttribute("data-d") === "11")), `${w} small multiples: hovering District 11 highlights it`);
    }
    await c11.click({ force: true });
    const open = await page.waitForFunction(() => +document.querySelector('.mc-unit[data-level=district] .mc-rider[data-group="commute"]').dataset.flow > 0, null, { timeout: 30000 }).then(() => true, () => false);
    await page.waitForTimeout(900);
    const FIG = "h4#commute-riders ~ .mc-area figure.mc-maps-fig[data-level=district]";
    const f2 = await page.evaluate((F) => {
      const svgs = [...document.querySelectorAll(F + " svg.mc-map-svg")], s = svgs.map((x) => x.querySelectorAll(".rf-svg path.rf-s").length);
      const one = svgs[0], segs = [...one.querySelectorAll(".rf-svg path.rf-s")], vb = one.getBoundingClientRect();
      const inside = segs.filter((p) => { const r = p.getBoundingClientRect(); return r.right > vb.left && r.left < vb.right && r.bottom > vb.top && r.top < vb.bottom; }).length;
      return { per: s, widths: new Set(segs.map((p) => p.getAttribute("stroke-width"))).size, inside, badges: [...one.querySelectorAll(".rf-badge text")].map((t) => t.textContent), outline: !!one.querySelector(".rf-area"), gl: !!document.querySelector(".mc-flow-map, .mc-rider .maplibregl-map") };
    }, FIG);
    const p2 = await page.evaluate(PANEL, '.mc-unit[data-level=district] .mc-rider[data-group="commute"] .rp');
    check(p2 && /District 11/.test(p2.text) && p2.bars === 4 && p2.ticks === 4, `${w} small multiples: clicking District 11 opens its panel, four bars each with one SF line (${p2 && p2.bars}, ${p2 && p2.ticks})`);
    check(p2 && p2.text.includes(`${d11.wait.toFixed(0)} min`) && p2.text.includes(`${d11.crowd.toFixed(0)} min`) && p2.text.includes(`${d11.ride.toFixed(0)} min`), `${w} small multiples: the panel prints the row's own figures (wait ${d11.wait}, standing ${d11.crowd}, transit ${d11.ride})`);
    check(open && f2.per[0] > 10 && f2.per.slice(1).every((n) => n === 0) && f2.widths > 5, `${w} small multiples: clicking District 11 draws its flow inside the map clicked, widths varying (${f2.per.join("/")} stretches per map, ${f2.widths} widths)`);
    check(f2.inside === f2.per[0] && f2.badges.length >= 2 && f2.outline && !f2.gl, `${w} small multiples: the flow sits on the map, top lines labelled, District 11 outlined, no separate flow map (${f2.inside} inside, ${f2.badges.join(",")})`);
    const lay = await page.evaluate((F) => {
      const box = document.querySelector('.mc-unit[data-level=district] .mc-rider[data-group="commute"]'), maps = document.querySelector(F + " .mc-maps").getBoundingClientRect().toJSON();
      return { panel: box.querySelector(".rp").getBoundingClientRect().toJSON(), maps, hl: [...document.querySelectorAll(F + " .hl[data-d]")].map((e) => e.getAttribute("data-d")) };
    }, FIG);
    check(!overlap(lay.panel, lay.maps), `${w} small multiples: the panel covers none of the three maps`);
    check(lay.hl.length > 0 && lay.hl.every((d) => d === "11"), `${w} small multiples: the linked highlight stays on District 11 (${lay.hl.join(",")})`);
    if (SHOTS) { await fig.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, `small-multiples-flow-${w}.png`) }); }
    const gone = () => page.evaluate((F) => !document.querySelector(F + " .rf-svg") && !document.querySelector('.mc-unit[data-level=district] .mc-rider[data-group="commute"]').dataset.flow, FIG);
    await c11.click({ force: true });
    await page.waitForTimeout(300);
    check(await gone(), `${w} small multiples: clicking District 11 again clears its flow`);
    await c11.click({ force: true });
    await page.waitForFunction(() => +document.querySelector('.mc-unit[data-level=district] .mc-rider[data-group="commute"]').dataset.flow > 0, null, { timeout: 30000 }).catch(() => {});
    // scrolling down to the panel slides the stacked maps under the resting mouse, which hovers another district, so
    // the pointer moves onto the panel first, as a reader's would
    const rp = page.locator('.mc-unit[data-level=district] .mc-rider[data-group="commute"] .rp').first();
    await rp.scrollIntoViewIfNeeded();
    const bb = await rp.boundingBox();
    await page.mouse.move(bb.x + 4, bb.y + bb.height - 4);
    await page.waitForTimeout(200);
    await page.click('.mc-unit[data-level=district] .mc-rider[data-group="commute"] .rp-x');
    await page.waitForTimeout(300);
    check(await gone(), `${w} small multiples: Close clears the flow`);
    check(!errors.length, `${w} small multiples: no script errors ${errors.join("; ")}`);
    await page.close();

    // the story's frame, on step 2's state
    page = await browser.newPage({ viewport: { width: w, height: h } });
    errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + ct.path + "/?story=1");
    await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
    await page.evaluate(() => window.ccSetState({ layer: "lines", metric: "crowd", district: 11 }));
    const sf = await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.flow > 0, null, { timeout: 30000 }).then(() => true, () => false);
    await page.evaluate(() => new Promise((ok) => { const m = document.querySelector(".cct-map").sfGL; if (m.loaded() && !m.isMoving()) ok(); else m.once("idle", ok); }));
    await page.waitForTimeout(600);
    let f3 = { n: 0 };
    for (let t = 0; t < 8 && !(f3.n > 0 && f3.badges >= 0); t++) { await page.waitForTimeout(500); f3 = await page.evaluate(FLOW, ".cct-map"); }
    const key = await page.evaluate(() => document.querySelector(".cct-key").textContent);
    check(sf && f3.n > 10 && f3.widths > 5 && f3.badges > 0 && f3.branches > 0 && /District 11/.test(key) && /standing room/.test(key), `${w} story: step 2 draws District 11's flow with badges and branch labels (${f3.n} stretches, ${f3.badges} badges, ${f3.branches} labels)`);
    check(key.includes(NO_READINGS_LABEL) && !/readings \(trains/i.test(key), `${w} story: the key's grey names what has no figure, and doesn't say trains send no readings`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `story-step2-${w}.png`) });
    check(!errors.length, `${w} story: no script errors ${errors.join("; ")}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
