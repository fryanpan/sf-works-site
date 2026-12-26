#!/usr/bin/env node
// The convenience map's panel for a trip with many destinations (work, high school), in Chromium through the dev
// server's renderer. Bryan, 2026-12-07: "If I'm looking at a trip type like work or school with a destination
// distribution, please show at first a summary level view of % of residents with each travel mode as the best option,
// and % that aren't free to drive. And if the user clicks on a destination bubble, then show 'Details for
// Destination: <x>'", and "If I'm in High School mode and I choose a census tract, please zoom out so I can see all
// high schools".
//
// For a block from the route fixtures (tests/fixtures/convenience-map-routes-bike-m/), checks that:
//   (a) work, opened with no dest: the panel is the summary, a "Best option" table whose shares add to 100% and whose
//       Drive row is 100% less the block's share free to not drive (the core's C.shareOf), and no details heading;
//   (b) a click on a destination circle: the heading reads "Details for Destination: <its label>", the mode rows give
//       its minutes, and the address carries dest;
//   (c) "Back to summary" returns to the summary and drops dest from the address;
//   (d) high school, at 1366 and 390 wide: every school circle sits inside the map's visible bounds, and a circle
//       click opens that school's details;
//   (e) no script errors;
//   (h) with no block picked, a tap picks the block MapLibre itself finds under the finger, at four spots; and on a
//       phone the tap makes no lookup in the map's tiles before its answer, since they take the time it has (200 ms).
//
//   node tests/convenience-spread-panel-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium) and the network, for MapLibre and the basemap.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { chromium } from "playwright";

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));
const CMC = (() => {
  const step = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(nodePath.join(HERE, "..", "src", "maplibre.mjs"), "utf8"))[1];
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(nodePath.join(HERE, "..", "..", "tools", "travel", "convenience-map-core.js"), "utf8").replace("__STEP__", step), ctx);
  return ctx.window.CMCore(JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "data.json"), "utf8")));
})();

const PAGE = "/transportation/convenience-map/";
const GEOIDS = JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "data.json"), "utf8")).geoid;
const BLOCK = 1259, GEOID = "0171022002";
const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes-bike-m", "routes");
const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "cm-spread-routes-"));
for (const f of fs.readdirSync(FIX)) fs.copyFileSync(nodePath.join(FIX, f), nodePath.join(dir, f));
fs.writeFileSync(nodePath.join(dir, "version.json"), JSON.stringify({ v: JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "routes.json"), "utf8")).v }));
process.env.CONVENIENCE_ROUTES_DIR = dir;
const devRender = await import("../scripts/dev-render.mjs");
const site = http.createServer(async (req, res) => {
  const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const SITE = `http://127.0.0.1:${site.address().port}${PAGE}`;

let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) { passes++; console.log(`  ok ${what}`); } else { failures++; console.log(`  FAIL ${what}`); } };

const browser = await chromium.launch();
try {
  for (const vp of [{ width: 1366, height: 768, label: "laptop" }, { width: 390, height: 844, label: "phone", isMobile: true }]) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.isMobile });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const open = async (kind) => {
      await page.goto(SITE + "?kind=" + kind + "&block=" + GEOID, { waitUntil: "load" });
      await page.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 });
      // the summary is in once the block's destinations are counted
      await page.waitForFunction(() => /Across \d/.test(document.getElementById("panel").innerText), null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(600);
      await page.evaluate(() => new Promise((ok) => { const m = window.__cmMap; if (m.loaded() && !m.isMoving()) ok(); else m.once("idle", ok); }));
    };
    const panel = () => page.evaluate(() => {
      const p = document.getElementById("panel");
      return { text: p.innerText.replace(/\s+/g, " "), h3: (p.querySelector("h3") || {}).textContent || "",
        sum: [...p.querySelectorAll("table.sum tr[data-sm]")].map((t) => ({ m: t.dataset.sm, pct: +t.lastElementChild.textContent.replace("%", "") })),
        rows: [...p.querySelectorAll("table.modes tr")].length, url: location.search };
    });
    // the circles drawn, each with its pixel on the page and whether the map's visible bounds hold it
    const circles = () => page.evaluate(async () => {
      const m = window.__cmMap, fc = await m.getSource("rtl").getData(), b = m.getBounds(), r = m.getCanvas().getBoundingClientRect();
      return fc.features.filter((f) => f.properties.t === "sp").map((f) => { const p = m.project(f.geometry.coordinates); return { j: f.properties.j, r: f.properties.r, inside: b.contains(f.geometry.coordinates), x: r.left + p.x, y: r.top + p.y }; });
    });
    const clickCircle = async (c) => {
      // a circle in view, clicked at its centre (the page scrolls a phone's map back into view first)
      await page.evaluate(() => document.getElementById("map").scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
      const cs = await circles(), cc = cs.find((x) => x.j === c.j);
      if (vp.isMobile) await page.touchscreen.tap(cc.x, cc.y); else await page.mouse.click(cc.x, cc.y);
      await page.waitForFunction(() => /Details for Destination/.test(document.getElementById("panel").innerText), null, { timeout: 5000 }).catch(() => {});
    };

    if (vp.label === "laptop") {
      // (a) work: the summary first
      await open("work");
      let p = await panel();
      check(!/Details for Destination/.test(p.text) && p.sum.length >= 2, `${vp.label} work (a): no dest opens the summary (${p.text.slice(0, 140)})`);
      const tot = p.sum.reduce((a, o) => a + o.pct, 0);
      check(tot === 100, `${vp.label} work (a): the summary's shares add to 100% (${JSON.stringify(p.sum)})`);
      const free = CMC.shareOf(BLOCK, "work", "best"), drive = p.sum.find((o) => o.m === "car");
      check(drive && Math.abs(drive.pct - (100 - 100 * free)) <= 1, `${vp.label} work (a): Drive is 100% less the block's share free to not drive (${drive && drive.pct}% vs ${(100 - 100 * free).toFixed(1)}%)`);
      check(p.sum.every((o) => o.pct >= 0) && p.sum.filter((o) => o.m !== "car").length >= 1, `${vp.label} work (a): at least one mode row beside Drive`);
      check(!new URLSearchParams(p.url).has("dest"), `${vp.label} work (a): the address has no dest (${p.url})`);

      // (b) a destination circle: its details
      const cs = (await circles()).filter((c) => c.inside).sort((a, b) => b.r - a.r);
      check(cs.length > 0, `${vp.label} work (b): destination circles are on the map (${cs.length})`);
      if (cs.length) {
        await clickCircle(cs[0]);
        p = await panel();
        check(/^Details for Destination: \S/.test(p.h3), `${vp.label} work (b): a circle click heads the panel "Details for Destination: <x>" (${p.h3})`);
        // circles overlap, so the one on top under the pointer may not be the one aimed at: the address names whichever opened
        check(/^\d+$/.test(new URLSearchParams(p.url).get("dest") || ""), `${vp.label} work (b): the address names the destination (${p.url})`);
        check(p.rows >= 3 && /\bmin\b/.test(p.text), `${vp.label} work (b): the details list each mode's minutes (${p.text.slice(0, 160)})`);
        // (c) back to the summary
        await page.click("#panel a.tosum"); await page.waitForTimeout(400);
        p = await panel();
        check(!/Details for Destination/.test(p.text) && p.sum.length >= 2 && !new URLSearchParams(p.url).has("dest"), `${vp.label} work (c): Back to summary returns to the summary and drops dest (${p.url})`);
      }
    }

    // (d) high school: every school in view, then a school's details
    await open("high");
    let p = await panel();
    check(p.sum.length >= 2 && p.sum.reduce((a, o) => a + o.pct, 0) === 100, `${vp.label} high (a): the summary's shares add to 100% (${JSON.stringify(p.sum)})`);
    const hs = await circles();
    check(hs.length >= 2 && hs.every((c) => c.inside), `${vp.label} high (d): all ${hs.length} school circles are inside the map's visible bounds (${hs.filter((c) => !c.inside).map((c) => c.j).join(", ") || "none out"})`);
    if (hs.length) {
      await clickCircle(hs.sort((a, b) => b.r - a.r)[0]);
      p = await panel();
      check(/^Details for Destination: \S/.test(p.h3) && new URLSearchParams(p.url).has("dest"), `${vp.label} high (b): a school's circle opens its details (${p.h3}; ${p.url})`);
    }
    if (vp.label === "laptop") {
      // (f) a school's count is its zip's, named as such (Bryan, 2026-12-07: "The math is really funny when I look at
      // a census tract and high school target"): block 0209001002 in 94110, Mission HS
      await page.goto(SITE + "?kind=high&block=0209001002&dest=11", { waitUntil: "load" });
      await page.waitForFunction(() => /Details for Destination/.test(document.getElementById("panel").innerText), null, { timeout: 60000 }).catch(() => {});
      p = await panel();
      check(/Details for Destination: Mission HS/.test(p.h3), `${vp.label} high (f): the deep link opens Mission HS's details (${p.h3})`);
      check(p.text.includes("14% of SFUSD high schoolers from 94110 (192 of 1,397)"), `${vp.label} high (f): the school's row names the zip's count (${p.text.slice(0, 160)})`);
      check(!p.text.includes("192 students"), `${vp.label} high (f): no bare "192 students"`);
      check(p.text.includes("School mix is SFUSD's by zip code (2025-26)"), `${vp.label} high (f): the school mix note shows`);
      // (g) a trip timed to the third-nearest place says so, and only such a trip (Bryan, 2026-12-07: "Make it clear in
      // the details panel that we're going to the third nearest, when we are"). The kinds are the data's own (D.nth).
      const NTH = JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "data.json"), "utf8")).nth || {};
      check(NTH.coffee === 3, `${vp.label} (g): the data times coffee to the third-nearest (${JSON.stringify(NTH)})`);
      const nthPanel = async (kind) => {
        await page.goto(SITE + "?kind=" + kind + "&block=0303013002", { waitUntil: "load" });
        await page.waitForFunction(() => /\bmin\b/.test(document.getElementById("panel").innerText) && !/Loading/.test(document.getElementById("panel").innerText), null, { timeout: 60000 }).catch(() => {});
        await page.waitForTimeout(500);
        return (await panel()).text;
      };
      let t = await nthPanel("coffee");
      check(/Third-nearest coffee shop/.test(t), `${vp.label} coffee (g): the panel says the trip is to the third-nearest coffee shop (${t.slice(0, 160)})`);
      // groceries are timed to the nearest store (any grocery always; a major grocery once the data drops it from nth)
      for (const k of ["grocery", "major"]) {
        if (NTH[k]) { console.log(`  skip ${k} (g): this build still times ${k} to place number ${NTH[k]} by nearness`); continue; }
        t = await nthPanel(k);
        check(!/nearest/i.test(t), `${vp.label} ${k} (g): no third-nearest wording for a trip to the nearest (${t.slice(0, 160)})`);
      }
    }
    // (h) the first tap on a block
    for (const at of [[-122.4194, 37.7599], [-122.4785, 37.7540], [-122.4100, 37.7980], [-122.3920, 37.7330]]) {
      await page.goto(SITE + "?kind=grocery", { waitUntil: "load" });
      await page.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 });
      const w = await page.evaluate(async (at) => {
        const m = window.__cmMap; m.jumpTo({ center: at, zoom: 15 }); await new Promise((ok) => m.once("idle", ok));
        document.getElementById("map").scrollIntoView({ block: "center" });
        const f = m.queryRenderedFeatures({ layers: ["b-fill"] })[0], c = f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
        // a point inside: the middle of the outline's box, moved on until the map's own lookup finds one block there
        const mid = [0, 1].map((k) => (Math.min(...c.map((p) => p[k])) + Math.max(...c.map((p) => p[k]))) / 2), P = m.project(mid), box = m.getCanvas().getBoundingClientRect();
        let pt = P, hit = []; for (let d = 0; d < 60 && hit.length !== 1; d += 3) { pt = { x: Math.min(box.width - 60, Math.max(20, P.x)) + d, y: Math.min(box.height - 60, Math.max(20, P.y)) }; hit = m.queryRenderedFeatures([pt.x, pt.y], { layers: ["b-fill"] }); }
        window.__looks = 0; const own = m.queryRenderedFeatures; m.queryRenderedFeatures = function () { if (!/block=/.test(location.search)) window.__looks++; return own.apply(this, arguments); };
        return { x: box.left + pt.x, y: box.top + pt.y, i: hit.length === 1 ? hit[0].properties.i : null };
      }, at);
      if (vp.isMobile) await page.touchscreen.tap(w.x, w.y); else await page.mouse.click(w.x, w.y);
      await page.waitForFunction(() => /block=/.test(location.search), null, { timeout: 5000 }).catch(() => {});
      const [got, looks] = await page.evaluate(() => [new URLSearchParams(location.search).get("block"), window.__looks]);
      check(w.i != null && got === GEOIDS[w.i].slice(5), `${vp.label} (h): a tap picks the block under it (${got}, the map's own lookup ${w.i == null ? "none" : GEOIDS[w.i].slice(5)})`);
      if (vp.isMobile) check(looks === 0, `${vp.label} (h): the tap makes no lookup in the map's tiles before its answer (${looks})`);
    }
    await page.screenshot({ path: nodePath.join(os.tmpdir(), `cm-spread-${vp.label}.png`) });
    check(!errors.length, `${vp.label} (e): no script errors (${errors.slice(0, 3).join("; ")})`);
    await page.close();
  }
} catch (e) {
  failures++; console.log(`  FAIL ${e.message.split("\n")[0]}`);
} finally {
  await browser.close();
  site.close();
}
console.log(`convenience spread panel: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
