#!/usr/bin/env node
// The convenience map's trip view reads cleanly: the route's only always-on labels are Home, the destination's name,
// each Muni leg's line badge and, on a ride, one callout at its least comfortable stretch. Bryan, 2026-12-12, on the
// Caltrain trip from a picked block: "The labels are far too detailed and make it impossible to read. For muni charts,
// use the standard iconography for muni lines. Don't say "Muni: 44". Skip showing stop names except on hover. Show
// start and end ("Home" and "4th and King")", and: "For bike ride, instead of showing a legend that's hard to read, use
// a callout directly on the map to indicate what's least comfortable."
//
// At 1366 x 768 and at 390 x 844 (a phone, touch), through the dev server's renderer with the route files of
// tests/fixtures/convenience-map-routes-bike-m/, it opens block 0171022002's Caltrain trip and checks:
//   Muni: the route's labels hold no "Muni:" text and no stop name; each ride carries a line badge (span.mb) with the
//     line's name; "Home" and the destination's name are labelled, and nothing else is;
//   stops: hovering a stop (laptop) or tapping one (phone) shows its name, and the tap leaves the picked block as is;
//   the picked block: outlined, with no circle around it (Bryan, 2026-12-12: "The circle overlapping the census
//     region is confusing. Just show the census tract outline");
//   ride: the panel has no "Least comfortable on this" line; one callout names the least comfortable stretch's figure
//     ("Cole St: 39% comfortable"), with a leader line to it, inside the map, over no other label and under nothing
//     else on the page.
//
//   node tests/convenience-route-labels-browser-test.mjs   [--shots <dir>] writes a screenshot of each view
//
// Needs Playwright's Chromium and the network, for MapLibre and the basemap.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const BLOCK = "0171022002", PAGE = "/transportation/convenience-map/";
const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes-bike-m", "routes");
const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "cm-labels-routes-"));
for (const f of fs.readdirSync(FIX)) fs.copyFileSync(nodePath.join(FIX, f), nodePath.join(dir, f));
fs.writeFileSync(nodePath.join(dir, "version.json"), JSON.stringify({ v: JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "routes.json"), "utf8")).v }));
process.env.CONVENIENCE_ROUTES_DIR = dir;
const devRender = await import("../scripts/dev-render.mjs");

// the trip's stops, from the fixture: no stop name may show until hover or tap
const legs = JSON.parse(fs.readFileSync(nodePath.join(FIX, "1259.json"), "utf8")).caltrain.transit.legs.filter((g) => g[0] !== "WALK");
const STOP_WORDS = legs.flatMap((g) => [g[3], g[4]]).filter(Boolean).map((n) => n.split(/[\s&/-]+/)[0]).filter((w) => w.length > 3);

const site = http.createServer(async (req, res) => {
  const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const URL0 = `http://127.0.0.1:${site.address().port}${PAGE}?kind=caltrain&block=${BLOCK}`;

let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) passes++; else { failures++; console.log(`  FAIL ${what}`); } };

const browser = await chromium.launch();
try {
  for (const vp of [{ w: 1366, h: 768, touch: false }, { w: 390, h: 844, touch: true }]) {
    const tag = `${vp.w}px`;
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const open = async (route) => {
      await page.goto(URL0 + "&route=" + route, { waitUntil: "load" });
      await page.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 });
      await page.waitForFunction((g) => { const t = document.getElementById("panel").innerText; return t.includes(g) && /\bmin\b/.test(t) && !/Loading/.test(t); }, BLOCK, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(900);
      await page.evaluate(() => new Promise((ok) => { const m = window.__cmMap; if (m.loaded()) ok(); else m.once("idle", ok); }));
      await page.waitForTimeout(400);
    };
    // the labels on the map: each span's kind, text, box, and whether it holds a line badge
    const labels = () => page.evaluate(() => [...document.querySelectorAll("#lab > span")].filter((e) => getComputedStyle(e).display !== "none").map((e) => {
      const r = e.getBoundingClientRect();
      return { k: e.dataset.k || "", txt: e.innerText.trim(), badge: !!e.querySelector(".mb") || e.classList.contains("mb"), x: r.left, y: r.top, w: r.width, h: r.height };
    }));
    const tipText = () => page.evaluate(() => { const t = document.getElementById("stop-tip"); return t && !t.hidden && getComputedStyle(t).display !== "none" ? t.innerText.trim() : ""; });

    // -- Muni ------------------------------------------------------------------------------------------------
    await open("transit");
    let L = await labels();
    const all = L.map((l) => l.txt).join(" | ");
    check(L.length > 0, `${tag} transit: the route is labelled (${all})`);
    check(!/Muni:/.test(all), `${tag} transit: no "Muni:" text on the route (${all})`);
    const badges = L.filter((l) => l.badge);
    check(badges.length >= legs.length && legs.every((g) => badges.some((b) => b.txt === g[1])), `${tag} transit: each ride has its line badge (${legs.map((g) => g[1]).join(", ")}; badges ${badges.map((b) => b.txt).join(", ")})`);
    check(L.some((l) => l.k === "home" && l.txt === "Home"), `${tag} transit: "Home" labels the start (${all})`);
    const dest = L.find((l) => l.k === "dest");
    check(dest && dest.txt.length > 0, `${tag} transit: the destination's name labels the end (${all})`);
    check(L.every((l) => l.k === "home" || l.k === "dest" || l.badge), `${tag} transit: no other label is always on (${all})`);
    check(!STOP_WORDS.some((w) => all.includes(w)), `${tag} transit: no stop name shows before hover or tap (${all}; stops ${STOP_WORDS.join(", ")})`);
    check(!(await tipText()), `${tag} transit: no stop name tip shows at first`);
    if (SHOTS) await page.screenshot({ path: nodePath.join(SHOTS, `convenience-route-transit-${vp.w}.png`) });
    const sel = await page.evaluate(() => {
      const m = window.__cmMap;
      return { circles: m.getStyle().layers.filter((l) => l.source === "bsel" && l.type === "circle").map((l) => l.id),
        outline: m.getLayer("b-sel") ? m.queryRenderedFeatures({ layers: ["b-sel"] }).length : -1 };
    });
    check(!sel.circles.length, `${tag}: no circle marks the picked block (${sel.circles.join(", ")})`);
    check(sel.outline > 0, `${tag}: the picked block's outline is drawn (${sel.outline} features)`);

    // a stop's place on the page
    const stop = await page.evaluate(async () => {
      const m = window.__cmMap, fc = await m.getSource("rtl").getData();
      const r = m.getCanvas().getBoundingClientRect();
      const f = fc.features.filter((x) => x.properties.t === "stop").map((x) => m.project(x.geometry.coordinates)).find((p) => p.x > 20 && p.y > 20 && p.x < r.width - 20 && p.y < r.height - 20);
      return f ? { x: r.left + f.x, y: r.top + f.y } : null;
    });
    check(stop, `${tag} transit: a stop is on screen`);
    if (stop) {
      if (vp.touch) {
        await page.touchscreen.tap(stop.x, stop.y); await page.waitForTimeout(700);
        const t = await tipText();
        check(t && STOP_WORDS.some((w) => t.includes(w)), `${tag} transit: tapping a stop shows its name ("${t}")`);
        const still = await page.evaluate(() => new URLSearchParams(location.search).get("block"));
        check(still === BLOCK, `${tag} transit: tapping a stop keeps the picked block (${still})`);
      } else {
        await page.mouse.move(stop.x, stop.y, { steps: 3 }); await page.waitForTimeout(300);
        const t = await tipText();
        check(t && STOP_WORDS.some((w) => t.includes(w)), `${tag} transit: hovering a stop shows its name ("${t}")`);
        if (SHOTS) await page.screenshot({ path: nodePath.join(SHOTS, `convenience-route-stop-hover-${vp.w}.png`) });
        await page.mouse.move(stop.x + 120, stop.y + 120, { steps: 3 }); await page.waitForTimeout(300);
        check(!(await tipText()), `${tag} transit: the stop's name goes when the pointer leaves it`);
      }
    }

    // -- the ride: one callout at its least comfortable stretch ------------------------------------------------
    await open("bike_c");
    const panel = await page.evaluate(() => document.getElementById("panel").innerText);
    check(!/Least comfortable on this/.test(panel), `${tag} bike: the panel has no "Least comfortable on this" line`);
    L = await labels();
    const w = L.filter((l) => l.k === "worst");
    check(w.length === 1 && /^.+: \d+% comfortable$/.test(w[0].txt), `${tag} bike: one callout names the least comfortable stretch ("${w.map((x) => x.txt).join(" | ")}")`);
    // the fixture's ride is least comfortable on a block of Cole St, at 39%
    check(w.length === 1 && w[0].txt === "Cole St: 39% comfortable", `${tag} bike: the callout names the street and its figure ("${w.map((x) => x.txt).join(" | ")}", want "Cole St: 39% comfortable")`);
    check(L.every((l) => ["home", "dest", "worst"].includes(l.k)), `${tag} bike: no other label is always on (${L.map((l) => l.txt).join(" | ")})`);
    if (w.length === 1) {
      const c = w[0];
      const lead = await page.evaluate(() => document.querySelectorAll("#lab-lead line[data-k=worst]").length);
      check(lead === 1, `${tag} bike: a leader line runs to the callout (${lead})`);
      const map = await page.evaluate(() => { const r = window.__cmMap.getCanvas().getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
      check(c.x >= map.x && c.y >= map.y && c.x + c.w <= map.x + map.w && c.y + c.h <= map.y + map.h, `${tag} bike: the callout sits inside the map (${JSON.stringify(c)} in ${JSON.stringify(map)})`);
      const over = L.filter((o) => o !== c && o.x < c.x + c.w && o.x + o.w > c.x && o.y < c.y + c.h && o.y + o.h > c.y);
      check(!over.length, `${tag} bike: the callout covers no other label (${over.map((o) => o.txt).join(", ")})`);
      // nothing else on the page (the panel, the controls) sits over it: the labels let the pointer through, so the
      // map's canvas is what is under each corner
      const under = await page.evaluate((b) => [[b.x + 2, b.y + 2], [b.x + b.w - 2, b.y + 2], [b.x + 2, b.y + b.h - 2], [b.x + b.w - 2, b.y + b.h - 2]]
        .map(([x, y]) => document.elementFromPoint(x, y)).every((e) => e === window.__cmMap.getCanvas()), c);
      check(under, `${tag} bike: nothing else on the page covers the callout`);
    }
    if (SHOTS) await page.screenshot({ path: nodePath.join(SHOTS, `convenience-route-bike-${vp.w}.png`) });
    check(!errors.length, `${tag}: no script errors (${errors.slice(0, 3).join("; ")})`);
    await ctx.close();
  }
} catch (e) {
  failures++; console.log(`  FAIL ${e.message.split("\n")[0]}`);
} finally {
  await browser.close();
  site.close();
}
console.log(`convenience route labels: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
