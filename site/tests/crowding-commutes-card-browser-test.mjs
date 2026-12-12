#!/usr/bin/env node
// Bryan, 2026-12-11, thread oxhay97lx17x on the white paper's "Crowding on the Commutes" card (District 11's commuter
// flow, state layer "lines", metric "crowd"): "there's too many confusing numbers on the map and the callouts are
// missing", and "you didn't switch to using a cleaner, more compact legend for the range of values". His map notes ask
// for line badges, a sequential grid legend, and at [1.5] "N riders on board" on the 14R plus a "14R Mission Rapid"
// callout, at [2] "NN% buses are standing room only" on a crowded 14R stretch and "NN% standing room" on an uncrowded one.
//
// In the story frame (?story=1&flow), at 1366 and 390 wide, for each of the card's three states:
//   the line badges carry no riders figure and the branch points' riders are hidden
//   the key is one row of adjoining swatches with the breaks written once under them, not a line of text per range
//   the callouts are the ones the state names, and their figures are the flow data's own (window.__riderFlows)
// And the explorable map (no ?flow) keeps its badges' riders and branch-point figures.
//
//   node tests/crowding-commutes-card-browser-test.mjs [--shots <dir>]
//
// Needs Playwright's Chromium and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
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

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const card = { layer: "lines", metric: "crowd", district: 11 };
const steps = [["1", card], ["1.5", { ...card, callout: "riders" }], ["2", { ...card, callout: "crowd" }]];

async function open(browser, w, h, query, st) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + ct.path + "/" + query);
  await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
  await page.evaluate((s) => window.ccSetState(s), st);
  await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.flow > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  return { page, errors };
}

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    for (const [k, st] of steps) {
      const { page, errors } = await open(browser, w, h, "?story=1&flow", st);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, key = document.querySelector(".cct-key");
        // the figures straight from the flow file: the busiest line's widest stretch, its most crowded stretch among
        // those with at least half its most riders, and the flow's least crowded stretch with a fifth of its most
        const g = window.__riderFlows["district-11"].commute, top = g.lines[0][0];
        const own = g.f.filter((s) => s[0] === top), lmax = Math.max(...own.map((s) => s[3])), all = Math.max(...g.f.map((s) => s[3]));
        const hot = Math.max(...own.filter((s) => s[3] >= 0.5 * lmax && s[2] != null).map((s) => s[2]));
        const low = Math.min(...g.f.filter((s) => s[3] >= 0.2 * all && s[2] != null).map((s) => s[2]));
        return {
          top, lmax, hot, low,
          badgeText: JSON.stringify(map.getLayoutProperty("rf-label", "text-field")),
          branch: map.getLayoutProperty("rf-br", "visibility"),
          ramp: key.querySelectorAll(".cct-ramp").length, swatches: key.querySelectorAll(".cct-ramp i").length,
          breaks: [...key.querySelectorAll(".cct-ramp-x em")].map((e) => e.textContent),
          rangeLines: [...key.querySelectorAll(":scope > span")].filter((s) => !s.matches(".cct-ramp, .cct-ramp-x") && /\d/.test(s.textContent)).map((s) => s.textContent),
          title: document.querySelector(".cct-city").textContent,
          callouts: [...document.querySelectorAll(".cct-callout")].map((e) => [e.dataset.k, e.textContent, getComputedStyle(e.querySelector("span")).color]),
        };
      });
      const tag = `${w} [${k}]`;
      check(r.badgeText === '""', `${tag}: line badges carry no riders figure (text-field ${r.badgeText})`);
      check(r.branch === "none", `${tag}: branch-point riders hidden`);
      check(r.ramp === 1 && r.swatches >= 5 && r.breaks.length === r.swatches - 1, `${tag}: key is one row of ${r.swatches} swatches with ${r.breaks.length} breaks (${r.breaks.join(" ")})`);
      check(!r.rangeLines.length, `${tag}: no line of text per range in the key (${r.rangeLines.join(" | ")})`);
      check(!/\d/.test(r.title), `${tag}: no figures in the map title ("${r.title}")`);
      const texts = r.callouts.map((c) => c[1]);
      // every number drawn on the map is a callout's
      const nums = texts.join(" ").match(/\d[\d,]*/g) || [];
      if (k === "1") check(!r.callouts.length, `${tag}: no callouts (${texts.join(" | ")})`);
      if (k === "1.5") {
        check(r.top === "14R", `${tag}: District 11's busiest line is the 14R (${r.top})`);
        check(texts.includes(`${Math.round(r.lmax).toLocaleString("en-US")} riders on board`), `${tag}: "${Math.round(r.lmax).toLocaleString("en-US")} riders on board" from the data (${texts.join(" | ")})`);
        check(texts.includes("14R Mission Rapid"), `${tag}: "14R Mission Rapid" callout`);
        check(nums.length === 2, `${tag}: only the callouts' numbers on the map (${nums.join(", ")})`);
      }
      if (k === "2") {
        const hotT = `${Math.round(100 * r.hot)}% buses are standing room only`, lowT = `${Math.round(100 * r.low)}% standing room`;
        check(texts.length === 2 && texts.includes(hotT) && texts.includes(lowT), `${tag}: "${hotT}" and "${lowT}" from the data (${texts.join(" | ")})`);
        check(!texts.some((t) => /riders|Mission Rapid/.test(t)), `${tag}: the 14R callouts are hidden`);
        const hc = r.callouts.find((c) => c[0] === "crowded");
        check(hc && hc[2] !== "rgb(21, 24, 28)", `${tag}: the crowded callout is in its stretch's colour (${hc && hc[2]})`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `card2-${w}-${k}.png`) });
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      await page.close();
    }
  }
  // the explorable map keeps its figures
  const { page, errors } = await open(browser, 1366, 768, "?story=1", card);
  const r = await page.evaluate(() => { const map = document.querySelector(".cct-map").sfGL; return { t: JSON.stringify(map.getLayoutProperty("rf-label", "text-field")), b: map.getLayoutProperty("rf-br", "visibility"), c: document.querySelectorAll(".cct-callout").length }; });
  check(r.t !== '""' && r.b !== "none" && !r.c, `outside the story: badges keep their riders, branch figures show, no callouts (${r.t}, ${r.b}, ${r.c})`);
  check(!errors.length, `outside the story: no script errors ${errors.join("; ")}`);
  await page.close();
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
