#!/usr/bin/env node
// The Comfort Map's trial biking layer in a real browser, at 1366x768 and on a 390 px phone: the key as it renders, a
// dot for every corner with no score when zoomed out, the level or range on each mark, and no street name running under
// a number or a box. The words and data are checked without a browser in tests/bike-corners-test.mjs.
//
//   node tests/bike-corners-browser-test.mjs            # needs Playwright's Chromium
//   SHOTS=/some/folder node tests/bike-corners-browser-test.mjs   # also writes screenshots
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.env.SHOTS || "";
const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : "text/html; charset=utf-8");
files.set(comfort.path + "/", await comfort.render());
for (const pg of await comfort.pages()) files.set(pg.path, pg.html ?? pg.body ?? pg.content);
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname), f = files.get(p);
  if (f == null) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": typeOf(p) }); res.end(f);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const URL0 = "http://127.0.0.1:" + server.address().port + comfort.path + "/?";
const D = JSON.parse(files.get(comfort.path + "/bike-corners.json")), C = JSON.parse(files.get(comfort.path + "/corners.json"));
const corner = (...n) => C.node.indexOf(D.node[D.s.findIndex((s) => n.every((x) => s.some((k) => D.names[k] === x)))]);

let failures = 0;
const check = (ok, what) => { if (!ok) failures++; console.log((ok ? "  ok   " : "  FAIL ") + what); };
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
for (const [w, h, o] of [[1366, 768, {}], [390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce", ...o }), errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  const open = async (q) => {
    await page.goto(URL0 + q); await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
    await page.waitForFunction(() => document.getElementById("map").sfGL.getLayer("bx-none"), null, { timeout: 60000 });
    await idle();
  };
  const idle = () => page.evaluate(() => new Promise((ok) => { const m = document.getElementById("map").sfGL; m.once("idle", ok); m.triggerRepaint(); setTimeout(ok, 15000); }));
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `cm-${n}-${w}.png`) }); };
  const drawn = (id) => page.evaluate((id) => document.getElementById("map").sfGL.queryRenderedFeatures({ layers: [id] }).length, id);

  await open("crossings=corners");
  const none = await drawn("bx-none"), levels = await drawn("bx");
  check(none > 2000 && levels > 2000, `${w}: all of SF draws its corners with no score too (${none} grey, ${levels} with a level)`);
  const key = await page.evaluate(() => { const k = document.getElementById("bxkey"), r = k.getBoundingClientRect(); return { heads: [...k.querySelectorAll("h2")].map((x) => x.textContent), text: k.textContent, bars: [...k.querySelectorAll(".sk-c")].map((c) => c.getBoundingClientRect().width), over: k.scrollWidth - k.clientWidth, w: r.width }; });
  check(key.heads.length === 3 && /Survey/.test(key.heads[1]), `${w}: the survey has its own heading (${key.heads.join(" | ")})`);
  check(key.bars.length === 4 && key.bars.every((b) => b > 40) && key.over <= 0, `${w}: the four levels draw on the range key and fit (${key.bars.map(Math.round)})`);
  check(/Half of SF's corners aren't scored/.test(key.text), `${w}: the key says half aren't scored`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  await shot("city");
  await page.evaluate(() => document.getElementById("bxkey").scrollIntoView({ block: "center" })); await shot("key");

  for (const lay of ["corners", "both"]) {
    await open(`crossings=${lay}&z=15.4&lat=37.76340&lng=-122.42200`);
    const seen = await page.evaluate(() => {
      const m = document.getElementById("map").sfGL, ls = m.getStyle().layers.map((l) => l.id), names = ls.filter((id) => /^highway-name-/.test(id));
      return { labels: m.queryRenderedFeatures({ layers: ["bx-n"] }).map((f) => f.properties.t), under: ["bx-n", "bx-box"].filter((id) => names.some((n) => ls.indexOf(n) > ls.indexOf(id))), names: names.length };
    });
    check(seen.labels.includes("1 to 2") && seen.labels.includes("1"), `${w} ${lay}: marks print a level or a range (${[...new Set(seen.labels)].join(", ")})`);
    check(!seen.under.length, `${w} ${lay}: numbers and boxes are placed before the ${seen.names} street name layers`);
    await shot(lay + "-17th");
  }
  for (const [n, want, q] of [["HOFF ST", /Crossing 17th St: level 1 to 2/, "z=16&lat=37.7633&lng=-122.4205"], ["SHOTWELL ST", /Not scored/, "z=16&lat=37.7635&lng=-122.4162"], ["MONUMENT WAY", /Crossing 17th St: level 2 to 3/, "z=16&lat=37.7616&lng=-122.4470"], ["VALENCIA ST", /Not scored/, "z=16&lat=37.7633&lng=-122.4217"]]) {
    await open("crossings=corners&" + q + "&corner=" + corner("17TH ST", n));
    await page.waitForSelector("#panel .bc-body", { timeout: 60000 }); await page.waitForTimeout(800);
    const p = await page.evaluate(() => { const e = document.getElementById("panel"); return { t: e.textContent.replace(/\s+/g, " "), over: e.scrollWidth - e.clientWidth }; });
    check(want.test(p.t) && p.over <= 0, `${w}: 17th and ${n}: ${(p.t.match(want) || ["missing"])[0]}`);
    await shot(n.split(" ")[0].toLowerCase());
  }
  check(!errs.length, `${w}: no script errors ${errs.slice(0, 2)}`);
  await page.close();
}
await browser.close(); server.close();
console.log(failures ? `bike-corners-browser-test: ${failures} failed` : "bike-corners-browser-test: ok");
process.exit(failures ? 1 : 0);
