#!/usr/bin/env node
// The Comfort Map's trial biking layer in a real browser, at 1366x768 and on a 390 px phone: every corner with a street
// to cross is drawn, the key renders as three classes and one grey dot, and a corner's details open and fit. The words
// and data are checked without a browser in tests/bike-corners-test.mjs.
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
  const none = await drawn("bx-none"), rated = await drawn("bx");
  check(await drawn("bx-empty") === 0, `${w}: no rings across all of SF`);
  check(rated > 5000 && none < 0.03 * rated, `${w}: all of SF draws its corners in color (${rated} in color, ${none} grey)`);
  const key = await page.evaluate(() => { const k = document.getElementById("bxkey"); return { heads: k.querySelectorAll("h2").length, lines: [...k.querySelectorAll("li")].map((x) => x.textContent), bars: [...k.querySelectorAll(".sk-c")].map((c) => c.getBoundingClientRect().width), over: k.scrollWidth - k.clientWidth }; });
  check(key.heads === 1 && key.lines.length === 5, `${w}: the key is one title, three classes, the grey dot and the ring (${key.lines.join(" | ")})`);
  check(key.bars.length === 3 && key.bars.every((b) => b > 40) && key.over <= 0, `${w}: the classes draw on the range key and fit (${key.bars.map(Math.round)})`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  await shot("city");
  await page.evaluate(() => document.getElementById("bxkey").scrollIntoView({ block: "center" })); await shot("key");

  for (const lay of ["corners", "both"]) {
    await open(`crossings=${lay}&z=15.4&lat=37.76340&lng=-122.42200`);
    const n = await drawn("bx");
    check(n > 20, `${w} ${lay}: 17th St's corners are drawn (${n})`);
    await shot(lay + "-17th");
  }
  for (const [n, want, q] of [["HOFF ST", /Fine for most adults/, "z=16&lat=37.7633&lng=-122.4205"], ["SHOTWELL ST", /Not rated/, "z=16&lat=37.7635&lng=-122.4162"], ["MONUMENT WAY", /Confident riders only/, "z=16&lat=37.7616&lng=-122.4470"], ["VALENCIA ST", /Fine for most adults/, "z=16&lat=37.7633&lng=-122.4217"]]) {
    await open("crossings=corners&" + q + "&corner=" + corner("17TH ST", n));
    await page.waitForSelector("#panel .bc-body", { timeout: 60000 }); await page.waitForTimeout(800);
    const p = await page.evaluate(() => { const e = document.getElementById("panel"); return { t: e.textContent.replace(/\s+/g, " "), over: e.scrollWidth - e.clientWidth }; });
    check(want.test(p.t) && p.over <= 0, `${w}: 17th and ${n}: ${(p.t.match(want) || ["missing"])[0]}`);
    await shot(n.split(" ")[0].toLowerCase());
  }
  // tapping a corner opens that corner, a ring or a place with no mark included, and names it
  for (const [a, b, want] of [["14TH ST", "RAMONA AVE", /14th St & Ramona Ave/], ["14TH ST", "WOODWARD ST", /14th St & Woodward St/], ["19TH ST", "CORBETT AVE", /19th St & Corbett Ave|Corbett Ave & 19th St/]]) {
    const [lng, lat] = D.pt[D.s.findIndex((s) => [a, b].every((x) => s.some((k) => D.names[k] === x)))].map((v) => v / 1e5);
    await open(`crossings=corners&z=15&lat=${lat}&lng=${lng}`);
    const at = await page.evaluate(([x, y]) => { const m = document.getElementById("map"), r = m.getBoundingClientRect(), q = m.sfGL.project([x, y]); return [r.left + q.x, r.top + q.y]; }, [lng, lat]);
    await page.mouse.click(...at); await page.waitForSelector("#panel .bc-body", { timeout: 60000 });
    const t = await page.evaluate(() => document.querySelector("#panel .dv-head").textContent.replace(/\s+/g, " "));
    check(want.test(t) && /Nothing to cross/.test(t), `${w}: a tap at ${a} and ${b} opens it (${t})`);
  }
  if (w < 760) {   // a short frame, as when the page sits inside another page's bars
    await page.setViewportSize({ width: w, height: 520 });
    await open("crossings=corners&corner=" + corner("17TH ST", "MONUMENT WAY"));
    await page.waitForSelector("#panel .bc-body", { timeout: 60000 }); await page.waitForTimeout(800);
    const b = await page.evaluate(() => document.querySelector("#panel .bc-body p").getBoundingClientRect().bottom);
    check(b <= 520, `${w}x520: why the corner is hard shows without scrolling (${Math.round(b)})`);
    await shot("short");
  }
  check(!errs.length, `${w}: no script errors ${errs.slice(0, 2)}`);
  await page.close();
}
await browser.close(); server.close();
console.log(failures ? `bike-corners-browser-test: ${failures} failed` : "bike-corners-browser-test: ok");
process.exit(failures ? 1 : 0);
